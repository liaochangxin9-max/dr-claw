import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { t3Models } from './t3Chats.js';

const ACTIVE_RUN_STATUSES = new Set([
  'running_subtasks',
  'subtask_failed',
  'paused',
  'running_lead',
  'cancelling',
]);

const SETTLED_THREAD_STATUSES = new Set([
  'completed',
  'idle',
  'failed',
  'interrupted',
  'cancelled',
  'rolled_back',
  'archived',
]);

const SUCCEEDED_THREAD_STATUSES = new Set(['completed', 'idle']);

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function safeLink(link) {
  return typeof link === 'string' && /^https:\/\/app\.t3\.codes\//.test(link) ? link : null;
}

function validateModel(model, effort) {
  const entry = t3Models.find((item) => item.model === model);
  if (!entry) fail(400, `Unsupported T3 model: ${model}`);
  const resolvedEffort = effort || entry.defaultEffort || entry.efforts[0];
  if (!entry.efforts.includes(resolvedEffort)) {
    fail(400, `Unsupported effort "${resolvedEffort}" for model ${model}`);
  }
  return {
    provider: entry.provider,
    model: entry.model,
    optionKey: entry.optionKey,
    effort: resolvedEffort,
  };
}

function normalizeTaskStatus(status) {
  const raw = String(status || '').trim().toLowerCase();
  if (!raw || raw === 'todo' || raw === 'open') return 'pending';
  if (raw === 'completed' || raw === 'complete') return 'done';
  if (raw === 'in_progress' || raw === 'inprogress') return 'in-progress';
  return raw;
}

function extractTasksContainer(raw) {
  if (Array.isArray(raw)) {
    return { mode: 'array', tag: 'master', tasks: raw, root: raw };
  }
  if (Array.isArray(raw?.tasks)) {
    return { mode: 'flat', tag: 'master', tasks: raw.tasks, root: raw };
  }
  if (raw && typeof raw === 'object') {
    const tag = raw.master && Array.isArray(raw.master.tasks)
      ? 'master'
      : Object.keys(raw).find((k) => Array.isArray(raw[k]?.tasks)) || 'master';
    return { mode: 'tagged', tag, tasks: Array.isArray(raw[tag]?.tasks) ? raw[tag].tasks : [], root: raw };
  }
  return { mode: 'tagged', tag: 'master', tasks: [], root: {} };
}

async function readPipelineTasks(projectPath) {
  const tasksFile = path.join(projectPath, '.pipeline', 'tasks', 'tasks.json');
  let rawText;
  try {
    rawText = await fs.readFile(tasksFile, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') fail(404, '当前项目尚未初始化研究任务看板（缺少 .pipeline/tasks/tasks.json）。');
    throw err;
  }
  const parsed = JSON.parse(rawText);
  const container = extractTasksContainer(parsed);
  return { tasksFile, ...container };
}

async function writeTaskStatus(projectPath, taskId, nextStatus, metadata = {}) {
  const { tasksFile, mode, tag, tasks, root } = await readPipelineTasks(projectPath);
  const idx = tasks.findIndex((item) => String(item.id) === String(taskId));
  if (idx === -1) return null;

  const now = new Date().toISOString();
  const updated = {
    ...tasks[idx],
    status: nextStatus,
    updatedAt: now,
    ...(metadata.reviewNote !== undefined ? { lastReviewNote: metadata.reviewNote } : {}),
    ...(Array.isArray(metadata.artifacts) && metadata.artifacts.length > 0
      ? { artifacts: metadata.artifacts }
      : {}),
  };

  const nextTasks = [...tasks];
  nextTasks[idx] = updated;

  let payload;
  if (mode === 'array') {
    payload = nextTasks;
  } else if (mode === 'flat') {
    payload = { ...root, tasks: nextTasks };
  } else {
    payload = {
      ...root,
      [tag]: {
        ...(root[tag] || {}),
        tasks: nextTasks,
        metadata: {
          ...(root[tag]?.metadata || {}),
          updated: now,
        },
      },
    };
  }

  const tmpFile = `${tasksFile}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
  await fs.rename(tmpFile, tasksFile);
  return updated;
}

function buildWorkerPrompt({ task, subtask, scopeNote }) {
  const lines = [
    '【只读子代理派单】请严格在只读模式下完成以下独立核查/调研任务，不要修改、创建或删除项目文件，避免与其他并行代理冲突。',
    `任务编号：#${task.id}`,
    `任务标题：${task.title || 'Untitled Task'}`,
    task.stage ? `所属阶段：${task.stage}` : '',
    task.description ? `任务说明：${task.description}` : '',
    task.testStrategy ? `验收标准：${task.testStrategy}` : '',
    Array.isArray(task.suggestedSkills) && task.suggestedSkills.length > 0
      ? `建议技能：${task.suggestedSkills.join(', ')}`
      : '',
    scopeNote ? `研究范围与基准说明：${scopeNote}` : '',
    `你的子任务角色：${subtask.role}`,
    `具体要求：${subtask.prompt}`,
    '回报格式：列出核查结论、直接证据（文件/表/数值引用）、发现的问题或不确定项。缺数据时明确标出“未验证/缺数据”，禁止编造。',
  ].filter(Boolean);
  return lines.join('\n');
}

function buildLeadPrompt({ task, scopeNote, subtasks, isSingle }) {
  const lines = [
    isSingle
      ? '【研究看板单代理执行】请按以下任务范围与验收标准推进任务，并给出结构化汇总报告。'
      : '【研究看板主协调代理汇总与复核】以下并行的只读子代理已完成各自核查。请你对照原始任务要求和证据逐项复算、处理分歧，并给出最终汇总报告。不要直接把 .pipeline/tasks/tasks.json 标为 done（任务将进入待审核状态由作者验收）。',
    `任务编号：#${task.id}`,
    `任务标题：${task.title || 'Untitled Task'}`,
    task.stage ? `所属阶段：${task.stage}` : '',
    task.description ? `任务说明：${task.description}` : '',
    task.testStrategy ? `验收标准：${task.testStrategy}` : '',
    Array.isArray(task.suggestedSkills) && task.suggestedSkills.length > 0
      ? `建议技能：${task.suggestedSkills.join(', ')}`
      : '',
    scopeNote ? `研究范围与基准说明：${scopeNote}` : '',
  ].filter(Boolean);

  if (!isSingle && subtasks.length > 0) {
    lines.push('', '=== 并行子代理回报 ===');
    for (const sub of subtasks) {
      lines.push(
        `\n[子任务：${sub.role} | 模型：${sub.model} | 状态：${sub.status}]`,
        sub.output_text || '(无输出)',
      );
    }
    lines.push(
      '',
      '请输出：1) 核验后的核心结论；2) 子代理之间的分歧及你的复算判断；3) 产出文件路径（如有）；4) 仍待确认或未通过项（如有，不得冒充完成）。',
    );
  } else if (task.nextActionPrompt) {
    lines.push('', `执行指引：${task.nextActionPrompt}`);
  }

  return lines.join('\n');
}

function extractLastAssistantText(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'assistant' && typeof messages[i].text === 'string' && messages[i].text.trim()) {
      return messages[i].text.trim();
    }
  }
  return '';
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t3_task_runs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      project_name TEXT NOT NULL,
      project_path TEXT NOT NULL,
      task_id TEXT NOT NULL,
      task_title TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      paused INTEGER NOT NULL DEFAULT 0,
      lead_model TEXT NOT NULL,
      lead_effort TEXT NOT NULL,
      lead_thread_id TEXT,
      lead_run_id TEXT,
      lead_link TEXT,
      lead_output TEXT NOT NULL DEFAULT '',
      scope_note TEXT NOT NULL DEFAULT '',
      review_note TEXT NOT NULL DEFAULT '',
      artifacts_json TEXT NOT NULL DEFAULT '[]',
      task_snapshot_json TEXT NOT NULL DEFAULT '{}',
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS t3_task_runs_owner ON t3_task_runs(user_id, project_name, project_path);
    CREATE TABLE IF NOT EXISTS t3_subtasks (
      id TEXT PRIMARY KEY,
      task_run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      role TEXT NOT NULL,
      model TEXT NOT NULL,
      effort TEXT NOT NULL,
      prompt TEXT NOT NULL,
      thread_id TEXT,
      run_id TEXT,
      link TEXT,
      status TEXT NOT NULL,
      output_text TEXT NOT NULL DEFAULT '',
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS t3_subtasks_run ON t3_subtasks(task_run_id, seq);
  `);
}

export function hasActiveT3TaskRun(db, userId, projectName) {
  try {
    ensureSchema(db);
    const row = db.prepare(`
      SELECT id FROM t3_task_runs
      WHERE user_id=? AND project_name=?
        AND status IN ('running_subtasks','subtask_failed','paused','running_lead','cancelling')
      LIMIT 1
    `).get(userId, projectName);
    return Boolean(row);
  } catch {
    return false;
  }
}

export function createT3Runs(db, cli, options = {}) {
  ensureSchema(db);
  const hasAutoResearchConflict = options.hasAutoResearchConflict || (() => false);
  const onTasksUpdated = options.onTasksUpdated || (() => {});
  const owner = (scope) => [scope.userId, scope.projectName, scope.projectPath];
  const where = 'user_id=? AND project_name=? AND project_path=?';

  // Per-run async mutex prevents two browsers refreshing at the same instant
  // from double-dispatching the lead synthesis turn.
  const runLocks = new Map();
  async function withRunLock(runId, fn) {
    const prev = runLocks.get(runId) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const tail = prev.then(() => gate);
    runLocks.set(runId, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (runLocks.get(runId) === tail) {
        runLocks.delete(runId);
      }
    }
  }

  function serializeSubtask(row) {
    return {
      id: row.id,
      role: row.role,
      model: row.model,
      effort: row.effort,
      prompt: row.prompt,
      threadId: row.thread_id || null,
      runId: row.run_id || null,
      link: safeLink(row.link),
      status: row.status,
      outputText: row.output_text || '',
      error: row.error || null,
      attempts: row.attempts ?? 0,
      updatedAt: row.updated_at,
    };
  }

  function hydrateRun(runRow) {
    if (!runRow) return null;
    const subRows = db.prepare('SELECT * FROM t3_subtasks WHERE task_run_id=? ORDER BY seq ASC').all(runRow.id);
    let artifacts = [];
    try {
      const parsed = JSON.parse(runRow.artifacts_json || '[]');
      if (Array.isArray(parsed)) artifacts = parsed;
    } catch {
      artifacts = [];
    }
    return {
      id: runRow.id,
      taskId: runRow.task_id,
      taskTitle: runRow.task_title,
      stage: runRow.stage || '',
      mode: runRow.mode,
      status: runRow.status,
      paused: Boolean(runRow.paused),
      leadModel: runRow.lead_model,
      leadEffort: runRow.lead_effort,
      leadThreadId: runRow.lead_thread_id || null,
      leadRunId: runRow.lead_run_id || null,
      leadLink: safeLink(runRow.lead_link),
      leadOutput: runRow.lead_output || '',
      scopeNote: runRow.scope_note || '',
      reviewNote: runRow.review_note || '',
      artifacts,
      error: runRow.error || null,
      subtasks: subRows.map(serializeSubtask),
      createdAt: runRow.created_at,
      updatedAt: runRow.updated_at,
    };
  }

  function lookupRun(scope, runId) {
    const row = db.prepare(`SELECT * FROM t3_task_runs WHERE id=? AND ${where}`).get(runId, ...owner(scope));
    if (!row) fail(404, '未找到对应的科研调度任务记录。');
    return row;
  }

  function list(scope) {
    const rows = db.prepare(`SELECT * FROM t3_task_runs WHERE ${where} ORDER BY created_at DESC LIMIT 30`).all(...owner(scope));
    return rows.map(hydrateRun);
  }

  async function start(scope, body = {}) {
    const taskId = String(body.taskId ?? '').trim();
    if (!taskId) fail(400, '请指定要调度的看板任务编号。');

    if (await hasAutoResearchConflict(scope)) {
      fail(409, '该项目已有原版自动研究正在运行，不能同时领取同一项目的任务。');
    }

    const activeSameTask = db.prepare(`
      SELECT id FROM t3_task_runs
      WHERE ${where} AND task_id=?
        AND status IN ('running_subtasks','subtask_failed','paused','running_lead','cancelling')
      LIMIT 1
    `).get(...owner(scope), taskId);
    if (activeSameTask) {
      fail(409, `任务 #${taskId} 已有进行中的 T3 调度记录，请先查看、重试或取消。`);
    }

    const { tasks } = await readPipelineTasks(scope.projectPath);
    const task = tasks.find((item) => String(item.id) === taskId);
    if (!task) fail(404, `未在任务看板中找到任务 #${taskId}。`);

    const taskStatus = normalizeTaskStatus(task.status);
    if (taskStatus === 'done') {
      fail(409, `任务 #${taskId} 已完成，无需重复调度。`);
    }

    // Enforce task dependency order strictly.
    const deps = Array.isArray(task.dependencies) ? task.dependencies : [];
    const unmetDeps = deps.filter((depId) => {
      const depTask = tasks.find((item) => String(item.id) === String(depId));
      return !depTask || normalizeTaskStatus(depTask.status) !== 'done';
    });
    if (unmetDeps.length > 0) {
      fail(409, `前置依赖任务尚未完成（#${unmetDeps.join(', #')}），请按依赖顺序推进。`);
    }

    const mode = body.mode === 'multi' ? 'multi' : 'single';
    const leadSel = validateModel(body.leadModel || 'claude-sonnet-5-5', body.leadEffort || 'medium');
    const scopeNote = typeof body.scopeNote === 'string' ? body.scopeNote.trim().slice(0, 4000) : '';

    let normalizedSubtasks = [];
    if (mode === 'multi') {
      const rawSubs = Array.isArray(body.subtasks) ? body.subtasks : [];
      if (rawSubs.length === 0 || rawSubs.length > 4) {
        fail(400, '多代理模式请提供 1 到 4 个并行子任务。');
      }
      normalizedSubtasks = rawSubs.map((sub, index) => {
        const role = String(sub?.role || '').trim().slice(0, 80);
        const prompt = String(sub?.prompt || '').trim().slice(0, 8000);
        if (!role || !prompt) fail(400, `第 ${index + 1} 个子任务缺少角色名或任务说明。`);
        const sel = validateModel(sub.model || 'gemini-4-neon', sub.effort || 'medium');
        return {
          id: randomUUID(),
          seq: index,
          role,
          prompt,
          selection: sel,
        };
      });
    }

    const runId = randomUUID();
    const now = new Date().toISOString();
    const initialStatus = mode === 'multi' ? 'running_subtasks' : 'running_lead';
    const taskSnapshot = {
      id: task.id,
      title: task.title || `Task #${taskId}`,
      stage: task.stage || '',
      description: task.description || '',
      testStrategy: task.testStrategy || '',
      suggestedSkills: Array.isArray(task.suggestedSkills) ? task.suggestedSkills : [],
      nextActionPrompt: task.nextActionPrompt || '',
    };

    db.transaction(() => {
      db.prepare(`
        INSERT INTO t3_task_runs
        (id, user_id, project_name, project_path, task_id, task_title, stage, mode, status, paused,
         lead_model, lead_effort, scope_note, task_snapshot_json, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?)
      `).run(
        runId, ...owner(scope), taskId, taskSnapshot.title, taskSnapshot.stage,
        mode, initialStatus, leadSel.model, leadSel.effort, scopeNote,
        JSON.stringify(taskSnapshot), now, now,
      );
      for (const sub of normalizedSubtasks) {
        db.prepare(`
          INSERT INTO t3_subtasks
          (id, task_run_id, seq, role, model, effort, prompt, status, attempts, updated_at)
          VALUES (?,?,?,?,?,?,?,'pending',0,?)
        `).run(sub.id, runId, sub.seq, sub.role, sub.selection.model, sub.selection.effort, sub.prompt, now);
      }
    })();

    // Mark task in-progress on the board under single-coordinator control.
    await writeTaskStatus(scope.projectPath, taskId, 'in-progress');
    onTasksUpdated(scope.projectName);

    if (mode === 'multi') {
      // Dispatch all read-only workers in parallel.
      const results = await Promise.allSettled(
        normalizedSubtasks.map(async (sub) => {
          const workerPrompt = buildWorkerPrompt({ task: taskSnapshot, subtask: sub, scopeNote });
          const started = await cli.start(scope.projectPath, workerPrompt, sub.selection);
          const ts = new Date().toISOString();
          db.prepare(`
            UPDATE t3_subtasks
            SET thread_id=?, run_id=?, link=?, status='running', error=NULL, attempts=attempts+1, updated_at=?
            WHERE id=?
          `).run(started.threadId, started.runId, safeLink(started.link), ts, sub.id);
        }),
      );
      let anyFailed = false;
      results.forEach((res, idx) => {
        if (res.status === 'rejected') {
          anyFailed = true;
          const ts = new Date().toISOString();
          db.prepare(`
            UPDATE t3_subtasks
            SET status='failed', error=?, attempts=attempts+1, updated_at=?
            WHERE id=?
          `).run(String(res.reason?.message || 'Dispatch failed').slice(0, 400), ts, normalizedSubtasks[idx].id);
        }
      });
      if (anyFailed) {
        db.prepare('UPDATE t3_task_runs SET status=?, updated_at=? WHERE id=?')
          .run('subtask_failed', new Date().toISOString(), runId);
      }
    } else {
      try {
        const leadPrompt = buildLeadPrompt({ task: taskSnapshot, scopeNote, subtasks: [], isSingle: true });
        const started = await cli.start(scope.projectPath, leadPrompt, leadSel);
        const ts = new Date().toISOString();
        db.prepare(`
          UPDATE t3_task_runs
          SET lead_thread_id=?, lead_run_id=?, lead_link=?, updated_at=?
          WHERE id=?
        `).run(started.threadId, started.runId, safeLink(started.link), ts, runId);
      } catch (err) {
        const ts = new Date().toISOString();
        db.prepare('UPDATE t3_task_runs SET status=?, error=?, updated_at=? WHERE id=?')
          .run('failed', String(err?.message || 'Lead dispatch failed').slice(0, 400), ts, runId);
        throw err;
      }
    }

    return hydrateRun(lookupRun(scope, runId));
  }

  async function inspectThread(threadId) {
    const snap = await cli.show(threadId);
    const thread = snap.thread || {};
    const status = thread.archived
      ? 'archived'
      : (thread.pendingRequestCount || thread.waitingForInput)
        ? 'waiting'
        : (thread.activeRunId && SETTLED_THREAD_STATUSES.has(thread.status))
          ? 'running'
          : (thread.status || 'unknown');
    const settled = SETTLED_THREAD_STATUSES.has(status) && !(thread.pendingRequestCount > 0);
    const succeeded = SUCCEEDED_THREAD_STATUSES.has(status) && !(thread.pendingRequestCount > 0);
    const outputText = extractLastAssistantText(snap.messages);
    const errorText = typeof snap.error === 'string' ? snap.error : snap.error?.message || null;
    return {
      status,
      settled,
      succeeded,
      outputText,
      errorText,
      link: safeLink(thread.link),
    };
  }

  async function sync(scope, runId) {
    return withRunLock(runId, async () => {
      let runRow = lookupRun(scope, runId);
      if (!ACTIVE_RUN_STATUSES.has(runRow.status)) {
        return hydrateRun(runRow);
      }

      const now = () => new Date().toISOString();

      // 1. Refresh all running subtasks in parallel
      const subRows = db.prepare('SELECT * FROM t3_subtasks WHERE task_run_id=? ORDER BY seq ASC').all(runId);
      const runningSubs = subRows.filter((s) => s.status === 'running' && s.thread_id);
      if (runningSubs.length > 0) {
        await Promise.allSettled(
          runningSubs.map(async (sub) => {
            const state = await inspectThread(sub.thread_id);
            if (!state.settled) {
              if (state.link && state.link !== sub.link) {
                db.prepare('UPDATE t3_subtasks SET link=?, updated_at=? WHERE id=?').run(state.link, now(), sub.id);
              }
              return;
            }
            if (state.succeeded && state.outputText) {
              db.prepare(`
                UPDATE t3_subtasks SET status='completed', output_text=?, link=COALESCE(?, link), error=NULL, updated_at=?
                WHERE id=?
              `).run(state.outputText, state.link, now(), sub.id);
            } else {
              const reason = state.errorText || `子任务状态异常（${state.status}）`;
              db.prepare(`
                UPDATE t3_subtasks SET status='failed', output_text=?, link=COALESCE(?, link), error=?, updated_at=?
                WHERE id=?
              `).run(state.outputText, state.link, reason.slice(0, 400), now(), sub.id);
            }
          }),
        );
      }

      // 2. Refresh lead thread if it exists and run is in running_lead or cancelling
      if (runRow.lead_thread_id && (runRow.status === 'running_lead' || runRow.status === 'cancelling')) {
        const leadState = await inspectThread(runRow.lead_thread_id);
        if (leadState.settled) {
          if (runRow.status === 'cancelling') {
            db.prepare(`
              UPDATE t3_task_runs SET status='cancelled', lead_output=?, lead_link=COALESCE(?, lead_link), updated_at=?
              WHERE id=?
            `).run(leadState.outputText, leadState.link, now(), runId);
            return hydrateRun(lookupRun(scope, runId));
          }
          if (leadState.succeeded && leadState.outputText) {
            db.prepare(`
              UPDATE t3_task_runs SET status='pending_review', lead_output=?, lead_link=COALESCE(?, lead_link), error=NULL, updated_at=?
              WHERE id=?
            `).run(leadState.outputText, leadState.link, now(), runId);
            await writeTaskStatus(scope.projectPath, runRow.task_id, 'review');
            onTasksUpdated(scope.projectName);
          } else {
            const reason = leadState.errorText || `主代理执行未完成（${leadState.status}）`;
            db.prepare(`
              UPDATE t3_task_runs SET status='failed', lead_output=?, lead_link=COALESCE(?, lead_link), error=?, updated_at=?
              WHERE id=?
            `).run(leadState.outputText, leadState.link, reason.slice(0, 400), now(), runId);
          }
          return hydrateRun(lookupRun(scope, runId));
        }
      }

      // 3. Evaluate subtask transitions
      runRow = lookupRun(scope, runId);
      const freshSubs = db.prepare('SELECT * FROM t3_subtasks WHERE task_run_id=? ORDER BY seq ASC').all(runId);
      const anyRunning = freshSubs.some((s) => s.status === 'running');
      const anyFailed = freshSubs.some((s) => s.status === 'failed');
      const allCompleted = freshSubs.length > 0 && freshSubs.every((s) => s.status === 'completed');

      if (runRow.status === 'cancelling') {
        if (!anyRunning && !runRow.lead_thread_id) {
          db.prepare('UPDATE t3_task_runs SET status=?, updated_at=? WHERE id=?').run('cancelled', now(), runId);
        }
        return hydrateRun(lookupRun(scope, runId));
      }

      if (runRow.mode === 'multi' && !runRow.lead_thread_id) {
        if (anyFailed && !anyRunning) {
          db.prepare('UPDATE t3_task_runs SET status=?, updated_at=? WHERE id=?').run('subtask_failed', now(), runId);
        } else if (allCompleted && !runRow.paused) {
          // Atomic claim so lead synthesis can only ever be dispatched once.
          const claimed = db.prepare(`
            UPDATE t3_task_runs SET status='running_lead', updated_at=?
            WHERE id=? AND lead_thread_id IS NULL AND paused=0 AND status IN ('running_subtasks','paused','subtask_failed')
          `).run(now(), runId);
          if (claimed.changes === 1) {
            let taskSnapshot = {};
            try { taskSnapshot = JSON.parse(runRow.task_snapshot_json || '{}'); } catch {}
            const leadSel = validateModel(runRow.lead_model, runRow.lead_effort);
            try {
              const leadPrompt = buildLeadPrompt({
                task: taskSnapshot,
                scopeNote: runRow.scope_note || '',
                subtasks: freshSubs,
                isSingle: false,
              });
              const started = await cli.start(scope.projectPath, leadPrompt, leadSel);
              db.prepare(`
                UPDATE t3_task_runs SET lead_thread_id=?, lead_run_id=?, lead_link=?, updated_at=?
                WHERE id=?
              `).run(started.threadId, started.runId, safeLink(started.link), now(), runId);
            } catch (err) {
              db.prepare('UPDATE t3_task_runs SET status=?, error=?, updated_at=? WHERE id=?')
                .run('failed', String(err?.message || 'Lead dispatch failed').slice(0, 400), now(), runId);
            }
          }
        }
      }

      return hydrateRun(lookupRun(scope, runId));
    });
  }

  async function pause(scope, runId) {
    return withRunLock(runId, async () => {
      const row = lookupRun(scope, runId);
      if (!ACTIVE_RUN_STATUSES.has(row.status) || row.status === 'cancelling') {
        fail(409, '当前状态不可暂停。');
      }
      const nextStatus = row.status === 'running_subtasks' ? 'paused' : row.status;
      db.prepare('UPDATE t3_task_runs SET paused=1, status=?, updated_at=? WHERE id=?')
        .run(nextStatus, new Date().toISOString(), runId);
      return hydrateRun(lookupRun(scope, runId));
    });
  }

  async function resume(scope, runId) {
    await withRunLock(runId, async () => {
      const row = lookupRun(scope, runId);
      if (!row.paused && row.status !== 'paused') {
        fail(409, '该任务并未处于暂停状态。');
      }
      const nextStatus = row.lead_thread_id ? 'running_lead' : 'running_subtasks';
      db.prepare('UPDATE t3_task_runs SET paused=0, status=?, updated_at=? WHERE id=?')
        .run(nextStatus, new Date().toISOString(), runId);
    });
    return sync(scope, runId);
  }

  async function cancel(scope, runId) {
    return withRunLock(runId, async () => {
      const row = lookupRun(scope, runId);
      if (!ACTIVE_RUN_STATUSES.has(row.status)) {
        fail(409, '该任务已结束，无需取消。');
      }
      const subs = db.prepare('SELECT * FROM t3_subtasks WHERE task_run_id=?').all(runId);
      const anyRunningSub = subs.some((s) => s.status === 'running');
      const leadActive = Boolean(row.lead_thread_id && row.status === 'running_lead');
      // Never mark cancelled while external T3 runs are still unconfirmed; wait until settled.
      const nextStatus = anyRunningSub || leadActive ? 'cancelling' : 'cancelled';
      db.prepare('UPDATE t3_task_runs SET status=?, paused=0, updated_at=? WHERE id=?')
        .run(nextStatus, new Date().toISOString(), runId);
      return hydrateRun(lookupRun(scope, runId));
    });
  }

  async function retrySubtask(scope, runId, subtaskId) {
    return withRunLock(runId, async () => {
      const row = lookupRun(scope, runId);
      if (row.mode !== 'multi' || row.lead_thread_id || !ACTIVE_RUN_STATUSES.has(row.status) || row.status === 'cancelling') {
        fail(409, '当前状态不可重试子任务。');
      }
      const sub = db.prepare('SELECT * FROM t3_subtasks WHERE id=? AND task_run_id=?').get(subtaskId, runId);
      if (!sub) fail(404, '未找到对应子任务。');
      if (sub.status !== 'failed') fail(409, '仅允许重试失败的子任务。');

      const sel = validateModel(sub.model, sub.effort);
      let taskSnapshot = {};
      try { taskSnapshot = JSON.parse(row.task_snapshot_json || '{}'); } catch {}

      const workerPrompt = buildWorkerPrompt({ task: taskSnapshot, subtask: sub, scopeNote: row.scope_note || '' });
      const ts = new Date().toISOString();
      try {
        const started = await cli.start(scope.projectPath, workerPrompt, sel);
        db.transaction(() => {
          db.prepare(`
            UPDATE t3_subtasks
            SET thread_id=?, run_id=?, link=?, status='running', error=NULL, attempts=attempts+1, updated_at=?
            WHERE id=?
          `).run(started.threadId, started.runId, safeLink(started.link), ts, sub.id);
          db.prepare('UPDATE t3_task_runs SET status=?, error=NULL, updated_at=? WHERE id=?')
            .run(row.paused ? 'paused' : 'running_subtasks', ts, runId);
        })();
      } catch (err) {
        db.prepare('UPDATE t3_subtasks SET error=?, attempts=attempts+1, updated_at=? WHERE id=?')
          .run(String(err?.message || 'Retry failed').slice(0, 400), ts, sub.id);
        throw err;
      }

      return hydrateRun(lookupRun(scope, runId));
    });
  }

  async function review(scope, runId, decision, body = {}) {
    return withRunLock(runId, async () => {
      const row = lookupRun(scope, runId);
      if (row.status !== 'pending_review') {
        fail(409, '只有处于「待审核」状态的任务才能执行验收操作。');
      }
      const reviewNote = typeof body.reviewNote === 'string' ? body.reviewNote.trim().slice(0, 2000) : '';
      const artifacts = Array.isArray(body.artifacts)
        ? body.artifacts.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 20)
        : [];
      const ts = new Date().toISOString();
      const nextRunStatus = decision === 'approve' ? 'approved' : 'rejected';
      const nextBoardStatus = decision === 'approve' ? 'done' : 'in-progress';

      db.prepare(`
        UPDATE t3_task_runs
        SET status=?, review_note=?, artifacts_json=?, updated_at=?
        WHERE id=?
      `).run(nextRunStatus, reviewNote, JSON.stringify(artifacts), ts, runId);

      await writeTaskStatus(scope.projectPath, row.task_id, nextBoardStatus, { reviewNote, artifacts });
      onTasksUpdated(scope.projectName);
      return hydrateRun(lookupRun(scope, runId));
    });
  }

  return {
    list,
    start,
    sync,
    pause,
    resume,
    cancel,
    retrySubtask,
    approve: (scope, runId, body) => review(scope, runId, 'approve', body),
    reject: (scope, runId, body) => review(scope, runId, 'reject', body),
  };
}
