import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createT3Chats } from '../utils/t3Chats.js';

const { cases, handoff } = JSON.parse(readFileSync(
  new URL('../../test/fixtures/t3-conversation-cases.json', import.meta.url), 'utf8',
));
const scenario = name => cases.find(item => item.name === name);
const scope = { userId: 1, projectName: 'demo', projectPath: 'D:\\workspace\\demo' };
const models = { codex: 'gpt-6.3-astra', claudeAgent: 'claude-sonnet-5-5', antigravity: 'gemini-4-neon' };
let db, chats, cli, id, thread;

function turn(model = models.codex, text = handoff.route) {
  return { id, requestId: randomUUID(), text, model, effort: 'high', previousRunId: thread.latestRunId };
}

beforeEach(() => {
  db = new Database(':memory:');
  id = randomUUID();
  thread = { threadId: randomUUID(), latestRunId: null, status: 'completed', pendingRequestCount: 0 };
  const messages = [];
  const select = ({ provider, model }) => {
    Object.assign(thread, { providerInstanceId: provider, model });
    return { instanceId: provider, model };
  };
  function record(text) {
    const runId = 'run-' + (1 + messages.length / 2);
    thread.latestRunId = runId;
    messages.push({ role: 'user', runId, text }, { role: 'assistant', runId, text: 'ok' });
    return { threadId: thread.threadId, runId };
  }
  cli = {
    start: vi.fn(async (_path, text, selection) => {
      select(selection);
      return record(text);
    }),
    configure: vi.fn(async (_threadId, selection) => select(selection)),
    send: vi.fn(async (_threadId, text) => record(text)),
    show: vi.fn(async () => structuredClone({ thread, messages, error: null })),
  };
  chats = createT3Chats(db, cli);
});

afterEach(() => db.close());

it('keeps one thread and the requested model per turn across Codex → Claude → Gemini → Codex', async () => {
  const sequence = [models.codex, models.claudeAgent, models.antigravity, models.codex];
  const prompts = [handoff.initialBaseline, handoff.revisedBaseline, handoff.file.text, handoff.marker];
  for (const [i, model] of sequence.entries()) {
    expect(await chats.send(scope, turn(model, prompts[i]))).toMatchObject({ id });
  }
  expect(cli.start).toHaveBeenCalledTimes(1);
  expect(cli.start).toHaveBeenCalledWith(scope.projectPath, prompts[0], expect.objectContaining({ provider: 'codex' }));
  expect(cli.configure.mock.calls.map(([tid, selection]) => [tid, selection.provider]))
    .toEqual(['claudeAgent', 'antigravity', 'codex'].map(provider => [thread.threadId, provider]));
  expect(cli.send.mock.calls).toEqual(prompts.slice(1).map(text => [thread.threadId, text]));
  const saved = await createT3Chats(db, cli).get(scope, id);
  expect(saved.messages.filter(m => m.role === 'assistant').map(m => m.model)).toEqual(sequence);
  expect(saved.messages.filter(m => m.role === 'user').map(m => m.text)).toEqual(prompts);
});

it('dispatches concurrent duplicate requests once, including after service restart', async () => {
  const fixture = scenario('duplicate-submit');
  const request = turn(models.codex, fixture.actions[0].text);
  const results = await Promise.allSettled(fixture.actions.map(async () => chats.send(scope, request)));
  expect(results.some(result => result.status === 'fulfilled')).toBe(true);
  await Promise.allSettled([Promise.resolve().then(() => createT3Chats(db, cli).send(scope, request))]);
  expect(cli.start).toHaveBeenCalledTimes(fixture.expect.dispatches);
  expect(cli.send).not.toHaveBeenCalled();
  expect(await chats.list(scope)).toHaveLength(1);
});

it('recovers a lost response from the original run without sending again', async () => {
  const fixture = scenario('lost-reply');
  await chats.send(scope, turn());
  await chats.send(scope, turn(models.codex, fixture.actions[0].text));
  const restarted = createT3Chats(db, cli);
  expect(await restarted.list(scope)).toMatchObject([{ id }]);
  const snapshot = await restarted.get(scope, id);
  expect(snapshot.latestRunId).toBe(fixture.expect.retrieveRun);
  expect(snapshot.messages.at(-1)).toMatchObject({ role: 'assistant', runId: fixture.expect.retrieveRun });
  expect(cli.send).toHaveBeenCalledTimes(fixture.expect.dispatches);
});

it.each([
  ['other user', { ...scope, userId: 2 }],
  ['other workspace', { ...scope, projectName: 'other', projectPath: 'D:\\workspace\\other' }],
])('isolates history and execution from %s', async (_, other) => {
  await chats.send(scope, turn());
  cli.show.mockClear();
  expect(await chats.list(other)).toEqual([]);
  await expect(async () => chats.get(other, id)).rejects.toThrow();
  await expect(async () => chats.send(other, turn(models.antigravity))).rejects.toThrow();
  expect(cli.show).not.toHaveBeenCalled();
  expect(cli.configure).not.toHaveBeenCalled();
  expect(cli.send).not.toHaveBeenCalled();
  expect(cli.start).toHaveBeenCalledTimes(1);
});

it.each([
  ...['approval-pending', 'waiting-for-user'].map(name => {
    const [snapshot, change] = scenario(name).actions;
    return [name, snapshot.thread, change.target];
  }),
  ['running without approval', { status: 'running' }, 'claudeAgent'],
  ['pending approval even when idle', { status: 'idle', pendingRequestCount: 1 }, 'claudeAgent'],
])('blocks switching and sending while %s', async (_, state, target) => {
  const current = state.providerInstanceId || 'codex';
  await chats.send(scope, turn(models[current]));
  Object.assign(thread, state);
  await expect(async () => chats.send(scope, turn(models[target]))).rejects.toThrow();
  expect(cli.configure).not.toHaveBeenCalled();
  expect(cli.send).not.toHaveBeenCalled();
  expect(thread.providerInstanceId).toBe(current);
});

it('rejects a stale browser turn before switching providers', async () => {
  await chats.send(scope, turn());
  const stale = turn(models.claudeAgent);
  await chats.send(scope, turn());
  await expect(async () => chats.send(scope, stale)).rejects.toThrow();
  expect(cli.configure).not.toHaveBeenCalled();
  expect(cli.send).toHaveBeenCalledTimes(1);
});

it('never falls back or dispatches when configuration fails', async () => {
  const fixture = scenario('model-unavailable');
  await chats.send(scope, turn());
  cli.configure.mockRejectedValueOnce(new Error(fixture.actions[1].stderr));
  await expect(async () => chats.send(scope, turn(models[fixture.actions[0].target]))).rejects.toThrow();
  expect(cli.configure).toHaveBeenCalledTimes(1);
  expect(cli.send).toHaveBeenCalledTimes(fixture.expect.dispatches);
  expect(cli.start).toHaveBeenCalledTimes(1);
});

it('reconciles a pending dispatch receipt when refresh sees the new runId', async () => {
  await chats.send(scope, turn(models.codex, 'turn 1'));
  // Simulate timeout after T3 actually accepted turn 2 and updated latestRunId.
  cli.send.mockImplementationOnce(async () => {
    thread.latestRunId = 'run-2';
    throw Object.assign(new Error('t3 thread send timed out'), { code: 'T3_CLI_TIMEOUT' });
  });
  await expect(async () => chats.send(scope, turn(models.claudeAgent, 'turn 2'))).rejects.toThrow(/timed out/);
  // Before refresh reconciles, another send with stale state is rejected.
  await expect(async () => chats.send(scope, turn(models.claudeAgent, 'turn 2 retry'))).rejects.toThrow();
  // Refreshing reconciles the pending receipt against run-2 so the next turn can proceed.
  const detail = await chats.get(scope, id);
  expect(detail.latestRunId).toBe('run-2');
  expect(await chats.send(scope, turn(models.antigravity, 'turn 3'))).toMatchObject({ id });
});

it('clears the pending receipt when CLI fails before dispatch (missing binary)', async () => {
  await chats.send(scope, turn(models.codex, 'turn 1'));
  cli.send.mockRejectedValueOnce(Object.assign(new Error('T3 CLI not found'), { code: 'T3_CLI_NOT_FOUND' }));
  await expect(async () => chats.send(scope, turn(models.codex, 'turn 2'))).rejects.toThrow(/not found/i);
  // Conversation is not deadlocked after a pre-dispatch error.
  expect(await chats.send(scope, turn(models.codex, 'turn 2 retry'))).toMatchObject({ id });
});

it('merges existing T3 Code threads, filters subagent/archived by default, and continues them seamlessly', async () => {
  const extThreadId = randomUUID();
  const externalThreads = [
    {
      threadId: extThreadId,
      title: 'T3 原生已有对话',
      model: 'gemini-4-neon',
      providerInstanceId: 'antigravity',
      status: 'completed',
      archived: false,
      parentThreadId: null,
      updatedAt: '2026-12-17T02:00:00Z',
    },
    {
      threadId: randomUUID(),
      title: '子代理子线程',
      model: 'claude-sonnet-5-5',
      providerInstanceId: 'claudeAgent',
      status: 'completed',
      archived: false,
      parentThreadId: extThreadId,
      updatedAt: '2026-12-17T01:50:00Z',
    },
    {
      threadId: randomUUID(),
      title: '已归档旧线程',
      model: 'gpt-6.3-astra',
      providerInstanceId: 'codex',
      status: 'completed',
      archived: true,
      parentThreadId: null,
      updatedAt: '2026-12-17T01:40:00Z',
    },
  ];
  cli.list = vi.fn(async () => externalThreads);

  // Default: top-level non-archived user chats only
  const defaultList = await chats.listWithExternal(scope);
  expect(defaultList.chats).toHaveLength(1);
  expect(defaultList.chats[0]).toMatchObject({ id: extThreadId, title: 'T3 原生已有对话', source: 't3' });
  expect(defaultList.hiddenSubagentCount).toBe(1);
  expect(defaultList.hiddenArchivedCount).toBe(1);

  // Include hidden: all 3 returned
  const fullList = await chats.listWithExternal(scope, { includeSubagents: true, includeArchived: true });
  expect(fullList.chats).toHaveLength(3);

  // Opening an unowned arbitrary threadId is rejected
  await expect(chats.get(scope, randomUUID())).rejects.toThrow(/not found/i);

  // Opening the verified project T3 thread binds it and loads messages
  thread.threadId = extThreadId;
  thread.latestRunId = 'run-existing-1';
  thread.providerInstanceId = 'antigravity';
  thread.model = 'gemini-4-neon';
  const opened = await chats.get(scope, extThreadId);
  expect(opened.id).toBe(extThreadId);
  expect(opened.latestRunId).toBe('run-existing-1');

  // Continuing on the same T3 thread switches model and sends directly via cli.send (not cli.start)
  const continued = await chats.send(scope, {
    id: extThreadId,
    requestId: randomUUID(),
    text: '在浏览器接着聊',
    model: models.claudeAgent,
    effort: 'high',
    previousRunId: 'run-existing-1',
  });
  expect(continued).toMatchObject({ id: extThreadId });
  expect(cli.start).not.toHaveBeenCalled();
  expect(cli.configure).toHaveBeenCalledWith(extThreadId, expect.objectContaining({ provider: 'claudeAgent' }));
  expect(cli.send).toHaveBeenCalledWith(extThreadId, '在浏览器接着聊');
});

it('continues an existing T3 thread on an unlisted/future model without forcing configure or 400', async () => {
  const futureThreadId = randomUUID();
  cli.list = vi.fn(async () => [{
    threadId: futureThreadId,
    title: '未来新型号对话',
    model: 'gpt-7-preview',
    providerInstanceId: 'codex',
    status: 'completed',
    archived: false,
    parentThreadId: null,
    updatedAt: '2026-12-17T03:00:00Z',
  }]);
  thread.threadId = futureThreadId;
  thread.latestRunId = 'run-future-1';
  thread.providerInstanceId = 'codex';
  thread.model = 'gpt-7-preview';

  const opened = await chats.get(scope, futureThreadId);
  expect(opened.model).toBe('gpt-7-preview');

  const sent = await chats.send(scope, {
    id: futureThreadId,
    requestId: randomUUID(),
    text: '不切模型直接续聊',
    model: 'gpt-7-preview',
    effort: opened.effort,
    previousRunId: 'run-future-1',
  });
  expect(sent).toMatchObject({ id: futureThreadId });
  expect(cli.configure).not.toHaveBeenCalled();
  expect(cli.send).toHaveBeenCalledWith(futureThreadId, '不切模型直接续聊');
});
