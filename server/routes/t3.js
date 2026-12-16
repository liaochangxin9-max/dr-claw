import { Router } from 'express';
import { realpath } from 'node:fs/promises';
import { autoResearchDb, db } from '../database/db.js';
import { listSearchableProjects } from '../projects.js';
import { getRemoteAccessMode, isT3RequestAllowed } from '../utils/accessPolicy.js';
import { createT3Chats, t3Models } from '../utils/t3Chats.js';
import { t3Cli } from '../utils/t3Cli.js';
import { createT3Runs } from '../utils/t3Runs.js';
import { broadcastTaskMasterTasksUpdate } from '../utils/taskmaster-websocket.js';

// The installed T3 client runs under the host user's identity and can grant
// full workspace access. Never expose it to unrelated Dr. Claw accounts or public origins.
export function createT3Router(options = {}) {
  const router = Router();
  const getWss = options.getWss || ((req) => req?.app?.locals?.wss || null);
  let chats;
  let runs;

  router.use('/:projectName', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const userId = req.user.id;
      if (!isT3RequestAllowed(req) || db.prepare('SELECT min(id) AS id FROM users').get()?.id !== userId) {
        return res.status(403).json({
          error: getRemoteAccessMode() === 'tailnet'
            ? 'T3 入口仅供本机或已授权私人网络（Tailnet）上的主账号使用。'
            : 'T3 入口仅供本机主账号使用。',
        });
      }
      const projectName = req.params.projectName;
      const project = (await listSearchableProjects(userId)).find(item => item.name === projectName);
      if (!project) return res.status(404).json({ error: '请先手动添加该项目，或从回收站恢复。' });
      const projectPath = await realpath(project.path);
      res.locals.scope = { userId, projectName, projectPath };
      chats ??= createT3Chats(db, t3Cli);
      runs ??= createT3Runs(db, t3Cli, {
        hasAutoResearchConflict: (scope) => Boolean(autoResearchDb?.getActiveRunForProject?.(scope.userId, scope.projectName)),
        onTasksUpdated: (name) => {
          const wss = getWss(req);
          if (wss) broadcastTaskMasterTasksUpdate(wss, name);
        },
      });
      next();
    } catch (error) {
      next(error);
    }
  });

  // Project T3 overview (merges Dr. Claw chats + existing T3 Code threads)
  router.get('/:projectName', async (req, res, next) => {
    try {
      const available = await t3Cli.probe().then(() => true, () => false);
      const includeSubagents = req.query.includeSubagents === '1';
      const includeArchived = req.query.includeArchived === '1';
      const listing = available
        ? await chats.listWithExternal(res.locals.scope, { includeSubagents, includeArchived })
        : { chats: chats.list(res.locals.scope), hiddenSubagentCount: 0, hiddenArchivedCount: 0 };
      res.json({
        available,
        remoteAccessMode: getRemoteAccessMode(),
        models: t3Models,
        chats: listing.chats,
        hiddenSubagentCount: listing.hiddenSubagentCount,
        hiddenArchivedCount: listing.hiddenArchivedCount,
        error: available ? undefined : '未找到 T3 Code 命令。请先启动本机 T3 Code，并确认 t3 在 PATH 中。',
      });
    } catch (error) {
      next(error);
    }
  });

  // Multi-agent Research Lab task orchestration routes (must be registered BEFORE /:projectName/:id)
  router.get('/:projectName/runs', async (_req, res, next) => {
    try {
      const available = await t3Cli.probe().then(() => true, () => false);
      const autoResearchActive = Boolean(
        autoResearchDb?.getActiveRunForProject?.(res.locals.scope.userId, res.locals.scope.projectName),
      );
      res.json({
        available,
        remoteAccessMode: getRemoteAccessMode(),
        autoResearchActive,
        models: t3Models,
        runs: runs.list(res.locals.scope),
        error: available ? undefined : '未找到 T3 Code 命令。请先启动本机 T3 Code，并确认 t3 在 PATH 中。',
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs', async (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Expected JSON' });
    try {
      const run = await runs.start(res.locals.scope, req.body ?? {});
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:projectName/runs/:runId', async (req, res, next) => {
    try {
      const run = await runs.sync(res.locals.scope, req.params.runId);
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/pause', async (req, res, next) => {
    try {
      const run = await runs.pause(res.locals.scope, req.params.runId);
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/resume', async (req, res, next) => {
    try {
      const run = await runs.resume(res.locals.scope, req.params.runId);
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/cancel', async (req, res, next) => {
    try {
      const run = await runs.cancel(res.locals.scope, req.params.runId);
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/subtasks/:subtaskId/retry', async (req, res, next) => {
    try {
      const run = await runs.retrySubtask(res.locals.scope, req.params.runId, req.params.subtaskId);
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/approve', async (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Expected JSON' });
    try {
      const run = await runs.approve(res.locals.scope, req.params.runId, req.body ?? {});
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/runs/:runId/reject', async (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Expected JSON' });
    try {
      const run = await runs.reject(res.locals.scope, req.params.runId, req.body ?? {});
      res.json({ run });
    } catch (error) {
      next(error);
    }
  });

  // Single-thread T3 chat routes
  router.get('/:projectName/:id', async (req, res, next) => {
    try {
      res.json(await chats.get(res.locals.scope, req.params.id));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:projectName/turns', async (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Expected JSON' });
    try {
      res.json(await chats.send(res.locals.scope, req.body ?? {}));
    } catch (error) {
      next(error);
    }
  });

  router.use((error, _req, res, _next) => {
    if (error.code === 'ENOENT') return res.status(404).json({ error: '未找到项目目录或 T3 命令。' });
    if (/no T3 Code project matches/i.test(error.message)) {
      return res.status(409).json({ error: '请先在 T3 Code 添加这个项目目录，然后再发送。' });
    }
    const status = [400, 404, 409, 502].includes(error.status) ? error.status : 502;
    res.status(status).json({
      error: error.code?.startsWith?.('SQLITE')
        ? '无法保存 T3 状态，请先检查原任务。'
        : String(error.message || 'T3 connection failed').slice(0, 400),
    });
  });

  return router;
}
