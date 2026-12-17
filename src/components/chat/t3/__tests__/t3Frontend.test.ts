import { describe, expect, it, vi } from 'vitest';
import { t3Excerpt } from '../../t3Entry';
import { buildT3Strings } from '../i18n';
import { collectProjectFilePaths } from '../T3Composer';
import {
  dispatchOpenT3Chat,
  readPreferT3Chat,
  subscribeOpenT3Chat,
  writePreferT3Chat,
} from '../t3Events';
import {
  MAX_ATTACHMENT_BYTES,
  composeTurnText,
  extractTextAttachments,
} from '../attachments';
import {
  isChatTurnSettled,
  isSafeT3Link,
  pickLatestChat,
  shouldPollChat,
  type T3ChatDetail,
} from '../types';
import type { ChatMessage } from '../../types/types';

describe('t3Excerpt', () => {
  it('keeps only visible user/assistant text turns and excludes reasoning, tool output, and skills', () => {
    const messages = [
      { type: 'user', content: '第一轮问题' },
      { type: 'assistant', content: '隐藏思考', isThinking: true },
      { type: 'assistant', content: '调用工具', isToolUse: true },
      { type: 'assistant', content: '工具结果', toolResult: { content: 'secret' } },
      { type: 'assistant', content: '技能指令', isSkillContent: true },
      { type: 'assistant', content: '被覆盖消息', isSuperseded: true },
      { type: 'assistant', content: '正在流式输出', isStreaming: true },
      { type: 'assistant', content: '第一轮正式回答' },
      { type: 'system', content: '系统提示' },
    ] as unknown as ChatMessage[];

    const excerpt = t3Excerpt(messages, '  继续修改摘要  ');
    expect(excerpt).toBe('[user] 第一轮问题\n\n[assistant] 第一轮正式回答\n\n继续修改摘要');
    expect(excerpt).not.toContain('隐藏思考');
    expect(excerpt).not.toContain('调用工具');
    expect(excerpt).not.toContain('工具结果');
    expect(excerpt).not.toContain('技能指令');
    expect(excerpt).not.toContain('系统提示');
  });

  it('retains at most the last 12 visible turns', () => {
    const messages = Array.from({ length: 16 }, (_, i) => ({
      type: i % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${i + 1}`,
    })) as unknown as ChatMessage[];

    const excerpt = t3Excerpt(messages, '');
    expect(excerpt).not.toContain('msg-4');
    expect(excerpt).toContain('[user] msg-5');
    expect(excerpt).toContain('[assistant] msg-16');
  });
});

describe('T3 text attachments', () => {
  it('accepts UTF-8 Chinese text files and formats safe fenced payload', async () => {
    const file = new File(['站距 713 米\n```js\nconsole.log(1)\n```'], '站距说明.txt', {
      type: 'text/plain',
    });
    const { added, rejected } = await extractTextAttachments([file], []);
    expect(rejected).toEqual([]);
    expect(added).toHaveLength(1);
    expect(added[0].name).toBe('站距说明.txt');

    const payload = composeTurnText('请核对站距', added);
    expect(payload).toContain('请核对站距');
    expect(payload).toContain('[Attachment: 站距说明.txt]');
    // Uses 4-backtick fence because file contains a 3-backtick fence
    expect(payload).toContain('````\n站距 713 米');
  });

  it('rejects binary files by extension, MIME type, or NUL bytes, and enforces 64 KiB cap', async () => {
    const pdf = new File(['%PDF-1.7'], 'paper.pdf', { type: 'application/pdf' });
    const nul = new File([new Uint8Array([65, 0, 66])], 'weird.txt', { type: 'text/plain' });
    const huge = new File(['a'.repeat(MAX_ATTACHMENT_BYTES + 1)], 'huge.txt', { type: 'text/plain' });

    const { added, rejected } = await extractTextAttachments([pdf, nul, huge], []);
    expect(added).toEqual([]);
    expect(rejected).toEqual([
      { fileName: 'paper.pdf', reason: 'binary' },
      { fileName: 'weird.txt', reason: 'binary' },
      { fileName: 'huge.txt', reason: 'tooLarge' },
    ]);
  });

  it('enforces the combined 64 KiB total attachment limit across multiple files', async () => {
    const half = 'x'.repeat(40 * 1024);
    const f1 = new File([half], 'a.txt', { type: 'text/plain' });
    const f2 = new File([half], 'b.txt', { type: 'text/plain' });

    const { added, rejected } = await extractTextAttachments([f1, f2], []);
    expect(added).toHaveLength(1);
    expect(rejected).toEqual([{ fileName: 'b.txt', reason: 'totalLimit' }]);
  });
});

describe('T3 status & link helpers', () => {
  const baseDetail: T3ChatDetail = {
    id: 'chat-1',
    title: 'Test',
    model: 'gemini-4-neon',
    effort: 'high',
    link: 'https://app.t3.codes/threads/env/t1',
    status: 'completed',
    latestRunId: 'run-1',
    pendingRequestCount: 0,
    messages: [],
  };

  it('treats completed/idle with 0 pending as settled and not polling', () => {
    expect(isChatTurnSettled(baseDetail)).toBe(true);
    expect(shouldPollChat(baseDetail)).toBe(false);
  });

  it('blocks settlement and keeps polling while running or approval pending', () => {
    expect(isChatTurnSettled({ ...baseDetail, status: 'running' })).toBe(false);
    expect(shouldPollChat({ ...baseDetail, status: 'running' })).toBe(true);
    expect(isChatTurnSettled({ ...baseDetail, status: 'idle', pendingRequestCount: 1 })).toBe(false);
    expect(shouldPollChat({ ...baseDetail, status: 'idle', pendingRequestCount: 1 })).toBe(true);
  });

  it('blocks sending on archived threads without polling forever', () => {
    const archived = { ...baseDetail, status: 'archived' };
    expect(isChatTurnSettled(archived)).toBe(false);
    expect(shouldPollChat(archived)).toBe(false);
  });

  it('validates safe T3 URLs and picks the latest chat summary', () => {
    expect(isSafeT3Link('https://app.t3.codes/threads/a/b')).toBe(true);
    expect(isSafeT3Link('javascript:alert(1)')).toBe(false);
    expect(
      pickLatestChat([
        { id: 'old', title: 'Old', updatedAt: '2026-12-16T01:00:00Z', model: 'a', effort: 'high' },
        { id: 'new', title: 'New', updatedAt: '2026-12-17T01:00:00Z', model: 'b', effort: 'high' },
      ])?.id,
    ).toBe('new');
  });

  it('provides localized research starter prompts and filters project file picker paths safely', () => {
    const zh = buildT3Strings('zh-CN');
    const en = buildT3Strings('en-US');
    expect(zh.starterPrompts.length).toBe(5);
    expect(en.starterPrompts.length).toBe(5);

    const paths = collectProjectFilePaths([
      {
        name: '03_论文版本',
        type: 'directory',
        children: [
          { name: '当前稿.docx', type: 'file' },
          { name: '~$当前稿.docx', type: 'file' },
        ],
      },
      {
        name: '.pytest_cache',
        type: 'directory',
        children: [{ name: 'README.md', type: 'file' }],
      },
      { name: '决策记录.tsv', type: 'file' },
      { name: '.gitignore', type: 'file' },
    ]);
    expect(paths).toEqual(['03_论文版本/当前稿.docx', '决策记录.tsv']);
  });

  it('dispatches open-T3-chat events and persists prefer-T3 flag safely', () => {
    const store = new Map<string, string>();
    const fakeWindow = Object.assign(new EventTarget(), {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    });
    vi.stubGlobal('window', fakeWindow);
    try {
    const received: Array<{ projectName: string; chatId: string }> = [];
    const unsubscribe = subscribeOpenT3Chat((detail) => received.push(detail));
    dispatchOpenT3Chat('demo-project', 't3-thread-1');
    unsubscribe();
    dispatchOpenT3Chat('demo-project', 't3-thread-2');
    expect(received).toEqual([{ projectName: 'demo-project', chatId: 't3-thread-1' }]);

    writePreferT3Chat(false);
    expect(readPreferT3Chat()).toBe(false);
    writePreferT3Chat(true);
    expect(readPreferT3Chat()).toBe(true);
    writePreferT3Chat(false);
    expect(readPreferT3Chat()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
