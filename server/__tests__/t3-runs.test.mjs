import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createT3Runs, hasActiveT3TaskRun } from '../utils/t3Runs.js';

function readTaskStatus(projectPath, taskId) {
  const file = path.join(projectPath, '.pipeline', 'tasks', 'tasks.json');
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const tasks = parsed.master?.tasks || parsed.tasks || [];
  return tasks.find((t) => String(t.id) === String(taskId));
}

describe('T3 multi-agent task board orchestrator', () => {
  let tmpDir;
  let db;
  let scope;
  let threads;
  let cli;
  let autoConflict;
  let broadcasts;
  let runs;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dr-claw-t3-runs-'));
    mkdirSync(path.join(tmpDir, '.pipeline', 'tasks'), { recursive: true });
    writeFileSync(
      path.join(tmpDir, '.pipeline', 'tasks', 'tasks.json'),
      JSON.stringify({
        master: {
          tasks: [
            {
              id: 1,
              title: '对比桂花线与青竹线站距',
              description: '核对两线路计算表与证据链',
              status: 'pending',
              stage: 'experiment',
              dependencies: [],
              suggestedSkills: ['nature-statistics'],
              testStrategy: '所有数值需与原表一致，缺数据标明未验证',
            },
            {
              id: 2,
              title: '撰写实验分析章节',
              description: '基于任务 1 的核验结果写稿',
              status: 'pending',
              stage: 'publication',
              dependencies: [1],
            },
          ],
        },
      }, null, 2),
      'utf8',
    );

    db = new Database(':memory:');
    scope = { userId: 1, projectName: 'bus-demo', projectPath: tmpDir };
    threads = new Map();
    let seq = 0;
    cli = {
      start: vi.fn(async (_cwd, prompt, selection) => {
        seq += 1;
        const threadId = `thr-${seq}`;
        const runId = `run-${seq}`;
        const link = `https://app.t3.codes/threads/env/${threadId}`;
        threads.set(threadId, {
          thread: { threadId, status: 'running', pendingRequestCount: 0, link, model: selection.model, providerInstanceId: selection.provider },
          messages: [{ role: 'user', runId, text: prompt }],
          error: null,
        });
        return { threadId, runId, link };
      }),
      show: vi.fn(async (threadId) => structuredClone(threads.get(threadId))),
    };

    autoConflict = false;
    broadcasts = [];
    runs = createT3Runs(db, cli, {
      hasAutoResearchConflict: () => autoConflict,
      onTasksUpdated: (name) => broadcasts.push(name),
    });
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function settleThread(threadId, status, replyText, error = null) {
    const entry = threads.get(threadId);
    entry.thread.status = status;
    entry.error = error;
    if (replyText) {
      entry.messages.push({ role: 'assistant', runId: 'r-done', text: replyText });
    }
  }

  it('runs 2 parallel read-only workers, deduplicates concurrent lead dispatch, enters review, and approves to done', async () => {
    const started = await runs.start(scope, {
      taskId: '1',
      mode: 'multi',
      leadModel: 'claude-sonnet-5-5',
      leadEffort: 'medium',
      scopeNote: '以青竹线为新基准，站距 713 米',
      subtasks: [
        { role: '表格计算核查', model: 'gemini-4-neon', effort: 'medium', prompt: '核对站距计算表' },
        { role: '证据一致性检查', model: 'claude-sonnet-5-5', effort: 'medium', prompt: '核查结论是否有证据支撑' },
      ],
    });

    expect(started.status).toBe('running_subtasks');
    expect(started.subtasks).toHaveLength(2);
    expect(cli.start).toHaveBeenCalledTimes(2);
    expect(readTaskStatus(tmpDir, 1).status).toBe('in-progress');
    expect(hasActiveT3TaskRun(db, 1, 'bus-demo')).toBe(true);

    // Both parallel workers finish
    settleThread(started.subtasks[0].threadId, 'completed', '表格核查通过：站距 713 米无误。');
    settleThread(started.subtasks[1].threadId, 'completed', '证据核查通过：青竹线基准可追溯。');

    // Simulate two devices refreshing simultaneously — lead synthesis MUST dispatch only once
    const [syncA, syncB] = await Promise.all([
      runs.sync(scope, started.id),
      runs.sync(scope, started.id),
    ]);
    expect(syncA.status).toBe('running_lead');
    expect(syncB.status).toBe('running_lead');
    expect(syncA.leadThreadId).toBe(syncB.leadThreadId);
    expect(cli.start).toHaveBeenCalledTimes(3);

    // Lead completes -> enters pending_review and board task becomes 'review' (never directly 'done')
    settleThread(syncA.leadThreadId, 'completed', '汇总核验通过，建议进入作者验收。');
    const restartedRuns = createT3Runs(db, cli, { onTasksUpdated: (n) => broadcasts.push(n) });
    const reviewed = await restartedRuns.sync(scope, started.id);
    expect(reviewed.status).toBe('pending_review');
    expect(reviewed.leadOutput).toContain('汇总核验通过');
    expect(readTaskStatus(tmpDir, 1).status).toBe('review');

    // Author explicitly approves -> task transitions to 'done'
    const approved = await restartedRuns.approve(scope, started.id, {
      reviewNote: '复核无误',
      artifacts: ['Experiment/table1.csv'],
    });
    expect(approved.status).toBe('approved');
    expect(readTaskStatus(tmpDir, 1).status).toBe('done');
    expect(hasActiveT3TaskRun(db, 1, 'bus-demo')).toBe(false);
    expect(broadcasts.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces task dependency order and mutual exclusion with legacy Auto Research', async () => {
    await expect(
      runs.start(scope, { taskId: '2', mode: 'single', leadModel: 'gemini-4-neon', leadEffort: 'medium' }),
    ).rejects.toThrow(/前置依赖/);

    autoConflict = true;
    await expect(
      runs.start(scope, { taskId: '1', mode: 'single', leadModel: 'gemini-4-neon', leadEffort: 'medium' }),
    ).rejects.toThrow(/原版自动研究/);
  });

  it('allows independent retry of a single failed worker without re-running sibling workers', async () => {
    const started = await runs.start(scope, {
      taskId: '1',
      mode: 'multi',
      leadModel: 'claude-sonnet-5-5',
      leadEffort: 'medium',
      subtasks: [
        { role: '计算核查', model: 'gemini-4-neon', effort: 'medium', prompt: '查表' },
        { role: '证据核查', model: 'claude-sonnet-5-5', effort: 'medium', prompt: '查证据' },
      ],
    });

    settleThread(started.subtasks[0].threadId, 'completed', '计算核查 OK');
    settleThread(started.subtasks[1].threadId, 'failed', '', 'Temporary error');

    const failedState = await runs.sync(scope, started.id);
    expect(failedState.status).toBe('subtask_failed');
    expect(failedState.subtasks[0].status).toBe('completed');
    expect(failedState.subtasks[1].status).toBe('failed');
    expect(failedState.leadThreadId).toBeNull();

    // Retry ONLY subtask 2
    const retried = await runs.retrySubtask(scope, started.id, started.subtasks[1].id);
    expect(retried.status).toBe('running_subtasks');
    expect(retried.subtasks[0].status).toBe('completed');
    expect(retried.subtasks[1].status).toBe('running');
    expect(retried.subtasks[1].attempts).toBe(2);
    expect(cli.start).toHaveBeenCalledTimes(3);

    settleThread(retried.subtasks[1].threadId, 'completed', '重试后证据核查 OK');
    const afterRetry = await runs.sync(scope, started.id);
    expect(afterRetry.status).toBe('running_lead');
    expect(cli.start).toHaveBeenCalledTimes(4);
  });

  it('respects pause/resume and never marks cancel complete while T3 threads are still running', async () => {
    const started = await runs.start(scope, {
      taskId: '1',
      mode: 'multi',
      leadModel: 'claude-sonnet-5-5',
      leadEffort: 'medium',
      subtasks: [{ role: '单只读核查', model: 'gemini-4-neon', effort: 'medium', prompt: '查表' }],
    });

    const paused = await runs.pause(scope, started.id);
    expect(paused.paused).toBe(true);

    settleThread(started.subtasks[0].threadId, 'completed', '已完成核查');
    const syncedWhilePaused = await runs.sync(scope, started.id);
    expect(syncedWhilePaused.leadThreadId).toBeNull();
    expect(cli.start).toHaveBeenCalledTimes(1);

    const resumed = await runs.resume(scope, started.id);
    expect(resumed.status).toBe('running_lead');
    expect(resumed.leadThreadId).toBeTruthy();

    // Cancel while lead is still running -> enters 'cancelling', NOT 'cancelled'
    const cancelling = await runs.cancel(scope, started.id);
    expect(cancelling.status).toBe('cancelling');

    // Once lead thread settles, transitions cleanly to 'cancelled'
    settleThread(resumed.leadThreadId, 'completed', 'late output');
    const cancelled = await runs.sync(scope, started.id);
    expect(cancelled.status).toBe('cancelled');
    expect(hasActiveT3TaskRun(db, 1, 'bus-demo')).toBe(false);
  });

  it('reverts task board status to in-progress when author rejects a pending_review run', async () => {
    const started = await runs.start(scope, {
      taskId: '1',
      mode: 'single',
      leadModel: 'gemini-4-neon',
      leadEffort: 'medium',
    });
    settleThread(started.leadThreadId, 'completed', '初版输出');
    const review = await runs.sync(scope, started.id);
    expect(review.status).toBe('pending_review');
    expect(readTaskStatus(tmpDir, 1).status).toBe('review');

    const rejected = await runs.reject(scope, started.id, { reviewNote: '缺少极端情形核对' });
    expect(rejected.status).toBe('rejected');
    expect(rejected.reviewNote).toBe('缺少极端情形核对');
    expect(readTaskStatus(tmpDir, 1).status).toBe('in-progress');
  });
});
