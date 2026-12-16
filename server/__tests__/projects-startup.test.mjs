import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

const originalEnv = {
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  DATABASE_PATH: process.env.DATABASE_PATH,
  WORKSPACES_ROOT: process.env.WORKSPACES_ROOT,
};

let tempRoot = null;
let loaded;
let workspacesRoot = null;

async function loadTestModules() {
  vi.resetModules();
  const database = await import('../database/db.js');
  await database.initializeDatabase();
  const projects = await import('../projects.js');
  loaded = { projects, database };
  return loaded;
}

function cliEncode(projectPath) {
  return projectPath.replace(/[^a-zA-Z0-9]/g, '-');
}

async function writeClaudeSession(projectPath, sessionId) {
  await mkdir(projectPath, { recursive: true });
  const dir = path.join(tempRoot, '.claude', 'projects', cliEncode(projectPath));
  await mkdir(dir, { recursive: true });
  const entry = {
    sessionId,
    type: 'user',
    uuid: `u-${sessionId}`,
    cwd: projectPath,
    timestamp: '2026-06-09T10:00:00.000Z',
    message: { role: 'user', content: 'hello' },
  };
  await writeFile(path.join(dir, `${sessionId}.jsonl`), `${JSON.stringify(entry)}\n`, 'utf8');
  return cliEncode(projectPath);
}

describe('getProjects on a cold server', () => {
  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'dr-claw-projects-startup-'));
    workspacesRoot = path.join(tempRoot, 'dr-claw');
    await mkdir(workspacesRoot, { recursive: true });
    process.env.HOME = tempRoot;
    process.env.USERPROFILE = tempRoot;
    process.env.DATABASE_PATH = path.join(tempRoot, 'db', 'auth.db');
    process.env.WORKSPACES_ROOT = workspacesRoot;
  });

  afterEach(async () => {
    await loaded?.projects.flushClaudeCwdCache();
    if (loaded?.database.db.open) loaded.database.db.close();
    loaded = undefined;
    vi.resetModules();
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it('discovers Claude and Codex paths only on demand without registering them', async () => {
    const first = path.join(workspacesRoot, '公交甲线');
    const second = path.join(workspacesRoot, '公交乙线');
    const third = path.join(workspacesRoot, '第三条');
    await writeClaudeSession(first, 'a1b2c3d4-0000-4000-8000-000000000001');
    await writeClaudeSession(second, 'a1b2c3d4-0000-4000-8000-000000000002');
    await writeClaudeSession(path.join(tempRoot, 'outside'), 'a1b2c3d4-0000-4000-8000-000000000003');
    await mkdir(third);
    const dir = path.join(tempRoot, '.codex', 'sessions');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'rollout-third.jsonl'), JSON.stringify({
      type: 'session_meta', payload: { id: 'codex-one', cwd: third }
    }) + '\n');
    const { projects, database } = await loadTestModules();
    expect(await projects.getProjects(null)).toEqual([]);
    const found = await projects.discoverProjects(null);
    expect(found.map(item => item.path).sort()).toEqual([first, second, third].sort());
    expect(database.projectDb.getAllProjects()).toEqual([]);
    expect(await projects.getProjects(null)).toEqual([]);

    const added = await projects.addProjectManually(first);
    const [visible] = await projects.getProjects(null);
    expect(visible.name).toBe(added.name);
    // Identical encoded Claude directory, separate real paths.
    expect(visible.sessions.map(item => item.id)).toEqual(['a1b2c3d4-0000-4000-8000-000000000001']);
    expect((await projects.getSessions(added.name)).total).toBe(1);
    expect((await projects.searchSessionContent('hello')).results.map(item => item.sessionId))
      .toEqual(['a1b2c3d4-0000-4000-8000-000000000001']);
    await projects.addProjectManually(third);
    const selected = (await projects.getProjects(null)).find(row => row.path === third);
    expect(selected.codexSessions.map(item => item.id)).toEqual(['codex-one']);
    expect((await projects.discoverProjects()).map(item => item.path)).toEqual([second]);
  });

  it('preserves old aliases, sessions and bookmarks across restart, trash and restore', async () => {
    const dir = path.join(workspacesRoot, '香港会议论文代码');
    const sid = 'a1b2c3d4-0000-4000-8000-000000000004';
    const legacy = await writeClaudeSession(dir, sid);
    const { projects, database } = await loadTestModules();
    const uid = database.userDb.createUser('owner', 'hash').id;
    const primary = projects.encodeProjectPath(dir);
    database.projectDb.upsertProject(legacy, uid, 'Legacy', dir, 0);
    database.projectDb.upsertProject(primary, uid, 'Paper', dir, 1, null, { manuallyAdded: true });
    expect(await projects.extractProjectDirectory(primary)).toBe(dir);
    database.sessionDb.upsertSessionFromSource(sid, legacy, 'claude', { displayName: 'First' });
    const added = await projects.addProjectManually(dir, null, uid);
    expect(added.name).toBe(primary);
    expect((await projects.loadProjectConfig())[primary].manuallyAdded).toBe(true);
    await projects.flushClaudeCwdCache();
    database.db.close();
    const next = await loadTestModules();
    const listed = await next.projects.getProjects(uid);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: primary, isStarred: true, displayName: 'Paper' });
    expect(listed[0].sessions.map(session => session.id)).toEqual([sid]);
    expect(next.database.projectDb.getAllProjects(uid)).toHaveLength(2);
    expect(await next.projects.isRegisteredSession(primary, sid, uid)).toBe(true);
    expect(await next.projects.isRegisteredSession(primary, sid, uid + 1)).toBe(false);
    const history = await next.projects.getSessionMessages(primary, sid, null, 0, 'claude', uid);
    expect(history[0].message.content).toBe('hello');
    await next.projects.deleteProject(primary, true, uid);
    expect(await next.projects.isRegisteredSession(primary, sid, uid)).toBe(false);
    expect(await next.projects.getProjects(uid)).toEqual([]);
    expect(await next.projects.discoverProjects(uid)).toEqual([]);
    expect((await next.projects.searchSessionContent('hello', { userId: uid })).results).toEqual([]);
    expect((await next.projects.getTrashedProjects(uid))[0].sessionCount).toBe(1);
    await next.projects.restoreProject(primary, uid);
    const [restored] = await next.projects.getProjects(uid);
    expect(restored.isStarred).toBe(true);
    expect(restored.sessions[0].id).toBe(sid);
  });

  it('claims an unowned historical row explicitly and keeps its ID after a restart', async () => {
    const dir = path.join(workspacesRoot, '旧记录');
    const legacy = await writeClaudeSession(dir, 'a1b2c3d4-0000-4000-8000-000000000005');
    const { projects, database } = await loadTestModules();
    const uid = database.userDb.createUser('claim', 'hash').id;
    database.projectDb.upsertProject(legacy, null, 'Historical', dir, 1, null, { extra: 42 });
    expect(await projects.getProjects(uid)).toEqual([]);
    expect((await projects.discoverProjects(uid)).map(row => row.path)).toEqual([dir]);
    expect((await projects.addProjectManually(dir, null, uid)).name).toBe(legacy);
    expect((await projects.loadProjectConfig())[legacy]).toMatchObject({
      ownerUserId: uid, manuallyAdded: true, originalPath: dir,
    });
    await projects.flushClaudeCwdCache();
    database.db.close();
    const next = await loadTestModules();
    expect(next.database.projectDb.getProjectById(legacy).metadata.extra).toBe(42);
    const [project] = await next.projects.getProjects(uid);
    expect(project).toMatchObject({ name: legacy, isStarred: true, displayName: 'Historical' });
    expect(project.sessions).toHaveLength(1);
    expect(await next.projects.discoverProjects(uid)).toEqual([]);
    await next.projects.deleteProject(legacy, true, uid);
    await expect(next.projects.addProjectManually(dir, null, uid)).rejects.toMatchObject({ code: 'PROJECT_TRASHED' });
  });

  it('keeps copies and worktrees distinct and does not import another user’s project', async () => {
    const paths = ['论文', 'copy/论文', '论文/.claude/worktrees/review'].map(name => path.join(workspacesRoot, name));
    const { projects, database } = await loadTestModules();
    const uid = database.userDb.createUser('first', 'hash').id;
    const other = database.userDb.createUser('second', 'hash').id;
    for (const dir of paths) {
      await mkdir(dir, { recursive: true });
      database.projectDb.upsertProject(projects.encodeProjectPath(dir), uid, 'Same', dir, 0, null, { manuallyAdded: true });
    }
    expect((await projects.getProjects(uid)).map(row => row.path).sort()).toEqual(paths.sort());
    expect(await projects.getProjects(other)).toEqual([]);
    expect(await projects.discoverProjects(other)).toEqual([]);
    await expect(projects.addProjectManually(paths[0], null, other)).rejects.toThrow();
    const primary = projects.encodeProjectPath(paths[0]);
    await expect(projects.getSessionMessages(primary, 'unrelated', null, 0, 'claude', other)).rejects.toThrow();
  });
});
