import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const spawnMock = vi.fn();

vi.mock('cross-spawn', () => ({
  default: (...args) => spawnMock(...args),
}));

const { t3Cli, createT3Cli } = await import('../utils/t3Cli.js');

function createMockChild({ withStdin = true } = {}) {
  const child = new EventEmitter();
  child.stdin = withStdin ? new PassThrough() : null;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = vi.fn(() => true);

  const stdinChunks = [];
  if (child.stdin) {
    child.stdin.on('data', (chunk) => {
      stdinChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
    });
  }
  child.getStdinUtf8 = () => Buffer.concat(stdinChunks).toString('utf8');

  return child;
}

function queueMockRun({
  stdout = '',
  stdoutChunks = null,
  stderr = '',
  code = 0,
  signal = null,
  error = null,
  autoClose = true,
  stdinError = null,
} = {}) {
  let capturedChild = null;
  spawnMock.mockImplementationOnce((command, args, options) => {
    const withStdin = Array.isArray(options?.stdio) ? options.stdio[0] === 'pipe' : true;
    const child = createMockChild({ withStdin });
    capturedChild = child;

    if (stdinError && child.stdin) {
      queueMicrotask(() => {
        child.stdin.emit('error', stdinError);
      });
    }

    if (error) {
      queueMicrotask(() => {
        child.emit('error', error);
      });
      return child;
    }

    if (autoClose) {
      queueMicrotask(() => {
        if (Array.isArray(stdoutChunks)) {
          for (const chunk of stdoutChunks) {
            child.stdout.write(chunk);
          }
        } else if (stdout) {
          child.stdout.write(stdout);
        }
        child.stdout.end();

        if (stderr) {
          child.stderr.write(stderr);
        }
        child.stderr.end();

        child.emit('close', code, signal);
      });
    }

    return child;
  });

  return () => capturedChild;
}

describe('t3Cli', () => {
  beforeEach(() => {
    spawnMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('probe', () => {
    it('runs t3 --version with hardened env and returns trimmed version string', async () => {
      queueMockRun({ stdout: '\uFEFFv0.1.17-nightly.20261216.6316\r\n' });

      const envKey = process.platform === 'win32' ? 'Path' : 'PATH';
      const version = await t3Cli.probe({
        env: { [envKey]: ['.', '', 'C:\\Users\\LCX\\.t3\\bin', '.\\'].join(path.delimiter) },
      });

      expect(version).toBe('v0.1.17-nightly.20261216.6316');
      expect(spawnMock).toHaveBeenCalledTimes(1);
      const [command, args, options] = spawnMock.mock.calls[0];
      expect(command).toBe('t3');
      expect(args).toEqual(['--version']);
      expect(options.shell).toBe(false);
      expect(options.windowsHide).toBe(true);
      expect(options.stdio).toEqual(['ignore', 'pipe', 'pipe']);
      expect(options.env.NoDefaultCurrentDirectoryInExePath).toBe('1');
      expect(options.env[envKey]).toBe('C:\\Users\\LCX\\.t3\\bin');
    });

    it('throws T3_CLI_NOT_FOUND on ENOENT or Windows 9009 without retrying', async () => {
      const enoent = Object.assign(new Error('spawn t3 ENOENT'), { code: 'ENOENT' });
      queueMockRun({ error: enoent });

      await expect(t3Cli.probe()).rejects.toMatchObject({
        code: 'T3_CLI_NOT_FOUND',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);

      spawnMock.mockReset();
      queueMockRun({ code: 9009, stderr: "'t3' is not recognized" });

      await expect(t3Cli.probe()).rejects.toMatchObject({
        code: 'T3_CLI_NOT_FOUND',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it('throws on empty version output', async () => {
      queueMockRun({ stdout: '   \r\n' });
      await expect(t3Cli.probe()).rejects.toMatchObject({
        code: 'T3_CLI_INVALID_RESULT',
      });
    });
  });

  describe('start', () => {
    it('passes projectPath, selection with option, no --wait, UTF-8 text via stdin, and safe cwd', async () => {
      const projectPath = 'D:\\workspace\\公交甲线';
      const trickyText = '请对比桂花线与青竹线：\r\n%COMSPEC% !PATH! & calc | whoami ^ > < "quoted" (a); `id`';
      const getChild = queueMockRun({
        stdout: JSON.stringify({
          threadId: 'thr-101',
          runId: 'run-201',
          link: 'http://127.0.0.1:3773/thread/thr-101',
        }),
      });

      const result = await t3Cli.start(projectPath, trickyText, {
        provider: 'codex',
        model: 'gpt-5.3-codex',
        optionKey: 'reasoningEffort',
        effort: 'high',
      });

      expect(result).toEqual({
        threadId: 'thr-101',
        runId: 'run-201',
        link: 'http://127.0.0.1:3773/thread/thr-101',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);

      const [command, args, options] = spawnMock.mock.calls[0];
      expect(command).toBe('t3');
      expect(args).toEqual([
        'thread',
        'start',
        projectPath,
        '-',
        '--provider',
        'codex',
        '--model',
        'gpt-5.3-codex',
        '--option',
        'reasoningEffort=high',
        '--json',
      ]);
      expect(args).not.toContain('--wait');
      expect(args.join(' ')).not.toContain('桂花线');
      expect(args.join(' ')).not.toContain('%COMSPEC%');
      expect(options.cwd).not.toBe(projectPath);
      expect(options.shell).toBe(false);
      expect(options.env.NoDefaultCurrentDirectoryInExePath).toBe('1');
      expect(getChild().getStdinUtf8()).toBe(trickyText);
    });

    it('omits --option when effort is empty or whitespace even if optionKey is given', async () => {
      for (const emptyEffort of ['', '   ', null, undefined]) {
        spawnMock.mockReset();
        queueMockRun({
          stdout: JSON.stringify({
            thread: { id: 'thr-nested-1' },
            runId: 'run-1',
          }),
        });

        const res = await t3Cli.start('/workspace/公交甲线', '你好', {
          provider: 'claudeAgent',
          model: 'claude-sonnet-5-5',
          optionKey: 'effort',
          effort: emptyEffort,
        });

        expect(res).toEqual({ threadId: 'thr-nested-1', runId: 'run-1' });
        expect('link' in res).toBe(false);
        const [, args] = spawnMock.mock.calls[0];
        expect(args).toEqual([
          'thread',
          'start',
          '/workspace/公交甲线',
          '-',
          '--provider',
          'claudeAgent',
          '--model',
          'claude-sonnet-5-5',
          '--json',
        ]);
      }
    });

    it('supports nested thread.threadId and nested run.id / thread.link shapes', async () => {
      queueMockRun({
        stdout: JSON.stringify({
          thread: { threadId: 'thr-202', link: 'http://localhost:3773/t/thr-202' },
          run: { id: 'run-202' },
        }),
      });

      const res = await t3Cli.start('D:\\My Projects\\公交甲线', '核对站距', {
        provider: 'antigravity',
        model: 'gemini-4-neon',
      });

      expect(res).toEqual({
        threadId: 'thr-202',
        runId: 'run-202',
        link: 'http://localhost:3773/t/thr-202',
      });
    });

    it('throws on conflicting top-level and nested thread ids or missing runId', async () => {
      queueMockRun({
        stdout: JSON.stringify({
          threadId: 'thr-1',
          thread: { id: 'thr-2' },
          runId: 'run-1',
        }),
      });
      await expect(
        t3Cli.start('D:\\workspace\\dr-claw', 'hi', { provider: 'codex', model: 'gpt-5' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_RESULT' });

      queueMockRun({
        stdout: JSON.stringify({ threadId: 'thr-1' }),
      });
      await expect(
        t3Cli.start('D:\\workspace\\dr-claw', 'hi', { provider: 'codex', model: 'gpt-5' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_RESULT' });
    });
  });

  describe('send', () => {
    it('sends UTF-8 text via stdin without --wait and normalizes nested thread.id', async () => {
      const text = '回执 4829 & %TEMP% ^ !VAR! | <tag>';
      const getChild = queueMockRun({
        stdout: JSON.stringify({
          thread: { id: '877d0862-6b5b-4113-af5b-975641bc2f38' },
          runId: 'run-77',
          link: 'http://127.0.0.1:3773/thread/877d0862-6b5b-4113-af5b-975641bc2f38',
        }),
      });

      const res = await t3Cli.send('877d0862-6b5b-4113-af5b-975641bc2f38', text);

      expect(res).toEqual({
        threadId: '877d0862-6b5b-4113-af5b-975641bc2f38',
        runId: 'run-77',
        link: 'http://127.0.0.1:3773/thread/877d0862-6b5b-4113-af5b-975641bc2f38',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toEqual(['thread', 'send', '877d0862-6b5b-4113-af5b-975641bc2f38', '-', '--json']);
      expect(args).not.toContain('--wait');
      expect(getChild().getStdinUtf8()).toBe(text);
    });

    it('rejects mismatched threadId and does not auto-resend', async () => {
      queueMockRun({
        stdout: JSON.stringify({ threadId: 'thr-other', runId: 'run-1' }),
      });

      await expect(t3Cli.send('thr-expected', 'hello')).rejects.toMatchObject({
        code: 'T3_CLI_INVALID_RESULT',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it('handles stdin EPIPE on early exit and reports process error cleanly', async () => {
      const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
      queueMockRun({ code: 1, stderr: 'Thread is locked', stdinError: epipe });

      await expect(t3Cli.send('thr-1', 'hello')).rejects.toThrow(/Thread is locked/);
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('configure', () => {
    it('passes provider, model, option and validates raw response match', async () => {
      const raw = {
        instanceId: 'claudeAgent',
        model: 'claude-sonnet-5-5',
        options: { effort: 'high' },
      };
      queueMockRun({ stdout: JSON.stringify(raw) });

      const res = await t3Cli.configure('thr-1', {
        provider: 'claudeAgent',
        model: 'claude-sonnet-5-5',
        optionKey: 'effort',
        effort: 'high',
      });

      expect(res).toEqual(raw);
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toEqual([
        'thread',
        'configure',
        'thr-1',
        '--provider',
        'claudeAgent',
        '--model',
        'claude-sonnet-5-5',
        '--option',
        'effort=high',
        '--json',
      ]);
    });

    it('omits --option when effort is empty and accepts response without options', async () => {
      const raw = { instanceId: 'antigravity', model: 'gemini-4-neon' };
      queueMockRun({ stdout: JSON.stringify(raw) });

      const res = await t3Cli.configure('thr-1', {
        provider: 'antigravity',
        model: 'gemini-4-neon',
        optionKey: 'reasoningEffort',
        effort: '',
      });

      expect(res).toEqual(raw);
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toEqual([
        'thread',
        'configure',
        'thr-1',
        '--provider',
        'antigravity',
        '--model',
        'gemini-4-neon',
        '--json',
      ]);
    });

    it('accepts configure response when CLI returns options as [{id, value}] array and rejects mismatch', async () => {
      const okRaw = {
        instanceId: 'antigravity',
        model: 'gemini-4-neon',
        options: [{ id: 'thought_level', value: 'high' }],
      };
      queueMockRun({ stdout: JSON.stringify(okRaw) });

      const res = await t3Cli.configure('thr-1', {
        provider: 'antigravity',
        model: 'gemini-4-neon',
        optionKey: 'thought_level',
        effort: 'high',
      });
      expect(res).toEqual(okRaw);

      spawnMock.mockReset();
      queueMockRun({
        stdout: JSON.stringify({
          instanceId: 'antigravity',
          model: 'gemini-4-neon',
          options: [{ id: 'thought_level', value: 'low' }],
        }),
      });
      await expect(
        t3Cli.configure('thr-1', {
          provider: 'antigravity',
          model: 'gemini-4-neon',
          optionKey: 'thought_level',
          effort: 'high',
        }),
      ).rejects.toMatchObject({ code: 'T3_CLI_CONFIG_MISMATCH' });
    });

    it('accepts configure response when CLI omits options field after applying --option', async () => {
      const raw = { instanceId: 'antigravity', model: 'gemini-4-neon' };
      queueMockRun({ stdout: JSON.stringify(raw) });

      const res = await t3Cli.configure('thr-1', {
        provider: 'antigravity',
        model: 'gemini-4-neon',
        optionKey: 'thought_level',
        effort: 'medium',
      });

      expect(res).toEqual(raw);
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toContain('--option');
      expect(args).toContain('thought_level=medium');
    });

    it('throws T3_CLI_CONFIG_MISMATCH on provider, model, or option mismatch without fallback', async () => {
      queueMockRun({
        stdout: JSON.stringify({ instanceId: 'codex', model: 'claude-sonnet-5-5' }),
      });
      await expect(
        t3Cli.configure('thr-1', { provider: 'claudeAgent', model: 'claude-sonnet-5-5' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_CONFIG_MISMATCH' });
      expect(spawnMock).toHaveBeenCalledTimes(1);

      spawnMock.mockReset();
      queueMockRun({
        stdout: JSON.stringify({ instanceId: 'codex', model: 'gpt-5-mini' }),
      });
      await expect(
        t3Cli.configure('thr-1', { provider: 'codex', model: 'gpt-5.3-codex' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_CONFIG_MISMATCH' });
      expect(spawnMock).toHaveBeenCalledTimes(1);

      spawnMock.mockReset();
      queueMockRun({
        stdout: JSON.stringify({
          instanceId: 'codex',
          model: 'gpt-5.3-codex',
          options: { reasoningEffort: 'low' },
        }),
      });
      await expect(
        t3Cli.configure('thr-1', {
          provider: 'codex',
          model: 'gpt-5.3-codex',
          optionKey: 'reasoningEffort',
          effort: 'high',
        }),
      ).rejects.toMatchObject({ code: 'T3_CLI_CONFIG_MISMATCH' });
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('show', () => {
    it('calls show with --messages 200 --json, decodes split UTF-8 chunks, and returns raw payload', async () => {
      const payload = {
        thread: { id: 'thr-9', status: 'idle', providerInstanceId: 'codex' },
        messages: [{ id: 'm1', role: 'assistant', text: '站距 713 米，青竹线已更新' }],
        error: null,
      };
      const fullBuf = Buffer.from(JSON.stringify(payload), 'utf8');
      // Split right inside a 3-byte Chinese UTF-8 sequence.
      const chineseIdx = fullBuf.indexOf(Buffer.from('站', 'utf8'));
      const chunk1 = fullBuf.subarray(0, chineseIdx + 1);
      const chunk2 = fullBuf.subarray(chineseIdx + 1);

      queueMockRun({ stdoutChunks: [chunk1, chunk2] });

      const res = await t3Cli.show('thr-9');
      expect(res).toEqual(payload);
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toEqual(['thread', 'show', 'thr-9', '--messages', '200', '--json']);
    });

    it('supports nested thread.threadId and preserves non-null thread error field without throwing', async () => {
      const payload = {
        thread: { threadId: 'thr-10', status: 'failed' },
        messages: [],
        error: { message: 'Model unavailable' },
      };
      queueMockRun({ stdout: JSON.stringify(payload) });

      const res = await t3Cli.show('thr-10');
      expect(res).toEqual(payload);
    });

    it('rejects malformed show payload or mismatched thread id', async () => {
      queueMockRun({
        stdout: JSON.stringify({ thread: { id: 'thr-wrong' }, messages: [], error: null }),
      });
      await expect(t3Cli.show('thr-10')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_RESULT' });

      queueMockRun({
        stdout: JSON.stringify({ thread: { id: 'thr-10' }, messages: 'bad', error: null }),
      });
      await expect(t3Cli.show('thr-10')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_RESULT' });
    });
  });

  describe('input validation and injection defense', () => {
    it('rejects dangerous projectPath values before spawning', async () => {
      const badPaths = [
        '',
        'relative/path',
        '--worktree=main',
        'D:\\proj & calc',
        'D:\\proj | whoami',
        'D:\\proj > out.txt',
        'D:\\proj < in.txt',
        'D:\\proj^&echo',
        'D:\\proj%COMSPEC%',
        'D:\\proj!PATH!',
        'D:\\proj"quote',
        'D:\\proj`id`',
        'D:\\proj;rm',
        'D:\\proj$(whoami)',
        'D:\\proj\r\ncalc',
        'D:\\proj\0null',
        'D:\\proj:stream',
        ' D:\\proj ',
      ];

      for (const badPath of badPaths) {
        await expect(
          t3Cli.start(badPath, 'hello', { provider: 'codex', model: 'gpt-5' }),
        ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      }
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('rejects dangerous threadId, selection fields, or empty/NUL text before spawning', async () => {
      await expect(t3Cli.send('thr-1 & calc', 'hi')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(t3Cli.send('-flag', 'hi')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(t3Cli.show('thr%PATH%')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(t3Cli.send('thr-1', '   ')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(t3Cli.send('thr-1', 'bad\0text')).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(
        t3Cli.configure('thr-1', { provider: 'codex|calc', model: 'gpt-5' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(
        t3Cli.configure('thr-1', { provider: 'codex', model: 'gpt-5 & echo' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(
        t3Cli.configure('thr-1', { provider: 'codex', model: 'gpt-5', optionKey: 'bad=key', effort: 'high' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(
        t3Cli.configure('thr-1', { provider: 'codex', model: 'gpt-5', optionKey: '', effort: 'high' }),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });
      await expect(
        t3Cli.start('D:\\workspace\\dr-claw', 'hi', null),
      ).rejects.toMatchObject({ code: 'T3_CLI_INVALID_INPUT' });

      expect(spawnMock).not.toHaveBeenCalled();
    });
  });

  describe('timeouts, output limits, and error handling', () => {
    it('kills child and throws T3_CLI_TIMEOUT when command hangs (no retry)', async () => {
      vi.useFakeTimers();
      const getChild = queueMockRun({ autoClose: false });
      const cli = createT3Cli({ timeoutMs: 50 });

      const promise = cli.show('thr-hang');
      const assertion = expect(promise).rejects.toMatchObject({ code: 'T3_CLI_TIMEOUT' });
      await vi.advanceTimersByTimeAsync(60);
      await assertion;

      expect(getChild().kill).toHaveBeenCalledWith('SIGTERM');
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it('kills child and throws T3_CLI_OUTPUT_LIMIT when stdout exceeds maxOutputBytes', async () => {
      const getChild = queueMockRun({ autoClose: false });
      const cli = createT3Cli({ showMaxOutputBytes: 64 });

      const promise = cli.show('thr-big');
      getChild().stdout.write('x'.repeat(100));

      await expect(promise).rejects.toMatchObject({ code: 'T3_CLI_OUTPUT_LIMIT' });
      expect(getChild().kill).toHaveBeenCalledWith('SIGTERM');
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it('throws concise error on non-zero exit without leaking huge stderr or prompt text', async () => {
      const hugeStderr = `Model unavailable\n${'detail '.repeat(200)}`;
      queueMockRun({ code: 1, stderr: hugeStderr });

      let caught;
      try {
        await t3Cli.send('thr-1', 'SECRET_PROMPT_CONTENT_12345');
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught.code).toBe('T3_CLI_EXIT_ERROR');
      expect(caught.exitCode).toBe(1);
      expect(caught.message).toContain('t3 thread send exited with code 1');
      expect(caught.message).toContain('Model unavailable');
      expect(caught.message).not.toContain('SECRET_PROMPT_CONTENT_12345');
      expect(caught.message.length).toBeLessThan(320);
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it('throws T3_CLI_INVALID_RESULT on invalid JSON output without retrying', async () => {
      queueMockRun({ stdout: 'not json at all' });

      await expect(t3Cli.show('thr-1')).rejects.toMatchObject({
        code: 'T3_CLI_INVALID_RESULT',
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('list', () => {
    it('calls t3 thread list --project <path> --json and normalizes thread summaries', async () => {
      queueMockRun({
        stdout: JSON.stringify([
          {
            threadId: '877d0862-6b5b-4113-af5b-975641bc2f38',
            title: 'transport-adapt 改造方案',
            model: 'gemini-4-neon',
            providerInstanceId: 'antigravity',
            status: 'completed',
            archived: false,
            parentThreadId: null,
            updatedAt: '2026-12-16T18:00:00Z',
          },
          {
            threadId: 'child-1',
            title: '子代理任务',
            model: 'claude-sonnet-5-5',
            providerInstanceId: 'claudeAgent',
            status: 'completed',
            archived: false,
            parentThreadId: '877d0862-6b5b-4113-af5b-975641bc2f38',
            updatedAt: '2026-12-16T17:00:00Z',
          },
        ]),
      });

      const items = await t3Cli.list('D:\\workspace\\dr-claw');
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({
        threadId: '877d0862-6b5b-4113-af5b-975641bc2f38',
        title: 'transport-adapt 改造方案',
        model: 'gemini-4-neon',
        archived: false,
        parentThreadId: null,
      });
      expect(items[1].parentThreadId).toBe('877d0862-6b5b-4113-af5b-975641bc2f38');
      const [, args] = spawnMock.mock.calls[0];
      expect(args).toEqual(['thread', 'list', '--project', 'D:\\workspace\\dr-claw', '--json']);
    });

    it('rejects non-array JSON from list', async () => {
      queueMockRun({ stdout: JSON.stringify({ oops: true }) });
      await expect(t3Cli.list('D:\\workspace\\dr-claw')).rejects.toMatchObject({
        code: 'T3_CLI_INVALID_RESULT',
      });
    });
  });
});
