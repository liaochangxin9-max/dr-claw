// T3 owns the transcript. Keep only the Dr. Claw binding and dispatch receipts
// here, so reopening a conversation never has to replay a prompt.
const standard = ['low', 'medium', 'high', 'xhigh'];
export const t3Models = [
  ['codex', 'gpt-6.3-astra', 'Codex · GPT-6.3 Astra', 'reasoningEffort'],
  ['codex', 'gpt-6.2-sol', 'Codex · GPT-6.2 Sol', 'reasoningEffort'],
  ['claudeAgent', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 'effort'],
  ['claudeAgent', 'claude-opus-5-5', 'Claude Opus 5.5', 'effort'],
  ['antigravity', 'gemini-4-neon', 'Gemini 4 Neon', 'thought_level'],
  ['antigravity', 'gemini-4-carbon', 'Gemini 4 Carbon', 'thought_level', standard.slice(0, 3)],
  ['antigravity', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'thought_level'],
].map(([provider, model, label, optionKey, efforts = standard]) =>
  ({ provider, model, label, optionKey, efforts, defaultEffort: 'high' }));

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const finished = new Set(['completed', 'idle', 'failed', 'interrupted', 'cancelled', 'rolled_back']);
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validate({ id, requestId, model, effort, text, previousRunId }) {
  if (typeof id !== 'string' || !uuid.test(id) || typeof requestId !== 'string' || !uuid.test(requestId) ||
      (previousRunId !== null && typeof previousRunId !== 'string')) fail(400, 'Invalid conversation or request ID');
  if (typeof text !== 'string' || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > 131072) {
    fail(400, '请发送非空文本，正文和附件合计不能超过 128 KiB。');
  }
  const entry = t3Models.find(item => item.model === model);
  if (!entry?.efforts.includes(effort)) fail(400, 'Unsupported T3 model or effort');
  return { provider: entry.provider, optionKey: entry.optionKey, model, effort };
}

function statusOf(thread) {
  if (thread.archived) return 'archived';
  if (thread.pendingRequestCount || thread.waitingForInput) return 'waiting';
  if (thread.activeRunId && finished.has(thread.status)) return 'running';
  return thread.status || 'unknown';
}

export function createT3Chats(db, cli) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t3_chats (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, project_name TEXT NOT NULL,
      project_path TEXT NOT NULL, thread_id TEXT UNIQUE NOT NULL, title TEXT NOT NULL,
      model TEXT NOT NULL, effort TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS t3_chat_owner ON t3_chats(user_id,project_name,project_path);
    CREATE TABLE IF NOT EXISTS t3_dispatches (
      request_id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, run_id TEXT,
      model TEXT NOT NULL, previous_run_id TEXT, created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS t3_pending ON t3_dispatches(chat_id) WHERE run_id IS NULL;
    CREATE INDEX IF NOT EXISTS t3_receipts ON t3_dispatches(chat_id,run_id);
  `);
  const owner = scope => [scope.userId, scope.projectName, scope.projectPath];
  const where = 'user_id=? AND project_name=? AND project_path=?';
  function list(scope) {
    return db.prepare(`SELECT id,title,model,effort,updated_at AS updatedAt
      FROM t3_chats WHERE ${where} ORDER BY updated_at DESC`).all(...owner(scope));
  }
  function lookup(scope, id) {
    const row = db.prepare(`SELECT * FROM t3_chats WHERE id=? AND ${where}`).get(id, ...owner(scope));
    if (!row && db.prepare('SELECT 1 FROM t3_chats WHERE id=?').get(id)) fail(404, 'Conversation not found');
    return row;
  }
  async function read(row) {
    const snapshot = await cli.show(row.thread_id);
    if (snapshot.thread?.threadId !== row.thread_id) fail(502, 'Unexpected T3 thread');
    return snapshot;
  }
  async function get(scope, id) {
    const row = lookup(scope, id);
    if (!row) fail(404, 'Conversation not found');
    const { thread, messages, error } = await read(row);
    const pending = db.prepare('SELECT request_id,previous_run_id FROM t3_dispatches WHERE chat_id=? AND run_id IS NULL').get(id);
    if (pending && thread.latestRunId && thread.latestRunId !== pending.previous_run_id) {
      db.prepare('UPDATE t3_dispatches SET run_id=? WHERE request_id=?').run(thread.latestRunId, pending.request_id);
    }
    const receipts = db.prepare('SELECT run_id,model FROM t3_dispatches WHERE chat_id=? AND run_id IS NOT NULL').all(id);
    const requested = new Map(receipts.map(item => [item.run_id, item.model]));
    const current = t3Models.find(entry => entry.model === thread.model && entry.provider === thread.providerInstanceId);
    const link = /^https:\/\/app\.t3\.codes\//.test(thread.link) ? thread.link : null;
    return {
      id, title: row.title, link, status: statusOf(thread), latestRunId: thread.latestRunId ?? null,
      pendingRequestCount: thread.pendingRequestCount ?? 0, runtimeMode: thread.runtimeMode,
      model: current?.model ?? row.model, effort: current && current.model !== row.model ? current.defaultEffort : row.effort,
      messages: messages.map(({ text, role, runId }) => ({ role, text, runId, model: requested.get(runId) })),
      error: typeof error === 'string' ? error : error?.message,
    };
  }
  const active = new Set();
  async function send(scope, body) {
    const selection = validate(body);
    const { id, requestId, text, model, effort, previousRunId } = body;
    const row = lookup(scope, id);
    const prior = db.prepare('SELECT * FROM t3_dispatches WHERE request_id=?').get(requestId);
    if (prior) {
      if (row && prior.chat_id === id && prior.run_id) return { id };
      fail(409, '该请求已提交，请刷新核对结果。');
    }
    if (active.has(id)) fail(409, '正在发送，请稍后刷新。');
    active.add(id);
    try {
      if (row) {
        const { thread } = await read(row);
        if (!finished.has(statusOf(thread)) || thread.pendingRequestCount) fail(409, '请先在 T3 完成当前轮次或审批。');
        if ((thread.latestRunId ?? null) !== previousRunId) fail(409, '对话已更新，请先刷新。');
      } else if (previousRunId !== null) {
        fail(404, 'Conversation not found');
      }
      // A lost acknowledgement must not cause another dispatch, even after a
      // server restart. Hold the receipt before calling the external service.
      const inserted = db.prepare(`INSERT OR IGNORE INTO t3_dispatches
        (request_id,chat_id,model,previous_run_id,created_at) VALUES (?,?,?,?,?)`)
        .run(requestId, id, model, previousRunId, new Date().toISOString());
      if (!inserted.changes) fail(409, '上次发送状态未确认，请在 T3 核对。');
      if (row) {
        try {
          const { thread } = await read(row);
          if (!finished.has(statusOf(thread)) || thread.latestRunId !== previousRunId) {
            fail(409, '对话已更新，请先刷新。');
          }
          if (thread.model !== model || thread.providerInstanceId !== selection.provider || row.effort !== effort || row.model !== model) {
            const configured = await cli.configure(row.thread_id, selection);
            if (configured.instanceId !== selection.provider || configured.model !== model) fail(502, 'T3 未应用所选模型。');
          }
        } catch (error) {
          db.prepare('DELETE FROM t3_dispatches WHERE request_id=?').run(requestId);
          throw error;
        }
      }
      let result;
      try {
        result = row ? await cli.send(row.thread_id, text) : await cli.start(scope.projectPath, text, selection);
      } catch (error) {
        if (error?.code === 'T3_CLI_NOT_FOUND' || error?.code === 'T3_CLI_INVALID_INPUT' ||
            /no T3 Code project matches/i.test(error?.message || '')) {
          db.prepare('DELETE FROM t3_dispatches WHERE request_id=?').run(requestId);
        }
        throw error;
      }
      if (!result.runId || !result.threadId || (row && result.threadId !== row.thread_id)) {
        fail(502, '未取得有效的执行回执，请在 T3 核对。');
      }
      db.transaction(() => {
        const now = new Date().toISOString();
        if (row) {
          db.prepare('UPDATE t3_chats SET updated_at=?,model=?,effort=? WHERE id=?').run(now, model, effort, id);
        } else {
          db.prepare(`INSERT INTO t3_chats
            (id,user_id,project_name,project_path,thread_id,title,model,effort,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?)`).run(id, ...owner(scope), result.threadId,
              Array.from(text.trim().split('\n')[0]).slice(0, 60).join(''), model, effort, now);
        }
        db.prepare('UPDATE t3_dispatches SET run_id=? WHERE request_id=?').run(result.runId, requestId);
      })();
      return { id };
    } finally {
      active.delete(id);
    }
  }
  return { list, send, get };
}
