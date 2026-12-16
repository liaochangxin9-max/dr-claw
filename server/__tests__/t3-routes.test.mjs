import express from 'express';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let testDb;
const searchableProjectsMock = vi.fn();
const t3CliMock = {
  probe: vi.fn(),
  list: vi.fn(),
  start: vi.fn(),
  send: vi.fn(),
  configure: vi.fn(),
  show: vi.fn(),
};

vi.mock('../database/db.js', () => ({
  get db() {
    return testDb;
  },
  autoResearchDb: {
    getActiveRunForProject: () => null,
  },
}));

vi.mock('../projects.js', () => ({
  listSearchableProjects: (...args) => searchableProjectsMock(...args),
}));

vi.mock('../utils/t3Cli.js', () => ({
  t3Cli: t3CliMock,
}));

const { createT3Router } = await import('../routes/t3.js');

function startServer(userIdRef) {
  const app = express();
  app.use(express.json());
  app.use('/api/t3', (req, _res, next) => {
    req.user = { id: userIdRef.current };
    next();
  }, createT3Router());

  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

describe('T3 Express router', () => {
  let tmpDir;
  let server;
  let baseUrl;
  const currentUser = { current: 1 };

  beforeEach(async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dr-claw-t3-route-'));
    testDb = new Database(':memory:');
    testDb.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)');
    testDb.prepare('INSERT INTO users (id, username) VALUES (1, ?), (2, ?)').run('primary', 'secondary');

    currentUser.current = 1;
    searchableProjectsMock.mockReset();
    searchableProjectsMock.mockResolvedValue([{ name: 'demo', path: tmpDir }]);
    Object.values(t3CliMock).forEach((fn) => fn.mockReset());
    t3CliMock.list.mockResolvedValue([]);

    const started = await startServer(currentUser);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    testDb.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects non-primary user accounts with 403', async () => {
    currentUser.current = 2;
    const res = await fetch(`${baseUrl}/api/t3/demo`);
    expect(res.status).toBe(403);
    expect(t3CliMock.probe).not.toHaveBeenCalled();
  });

  it('rejects non-local Origin header with 403', async () => {
    const res = await fetch(`${baseUrl}/api/t3/demo`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(res.status).toBe(403);
    expect(t3CliMock.probe).not.toHaveBeenCalled();
  });

  it('returns 404 when the project is not manually registered', async () => {
    searchableProjectsMock.mockResolvedValue([]);
    const res = await fetch(`${baseUrl}/api/t3/demo`);
    expect(res.status).toBe(404);
  });

  it('returns available=true with model list when t3 CLI probe succeeds', async () => {
    t3CliMock.probe.mockResolvedValue('v0.1.17');
    const res = await fetch(`${baseUrl}/api/t3/demo`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = await res.json();
    expect(data.available).toBe(true);
    expect(data.chats).toEqual([]);
    expect(data.models.map((m) => m.provider)).toEqual(
      expect.arrayContaining(['codex', 'claudeAgent', 'antigravity']),
    );
  });

  it('returns available=false and helpful error when t3 CLI probe fails', async () => {
    t3CliMock.probe.mockRejectedValue(new Error('ENOENT'));
    const res = await fetch(`${baseUrl}/api/t3/demo`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.available).toBe(false);
    expect(data.error).toContain('T3 Code');
  });

  it('enforces JSON content-type on POST /turns and maps unadded T3 project to 409', async () => {
    const badCt = await fetch(`${baseUrl}/api/t3/demo/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    expect(badCt.status).toBe(415);

    t3CliMock.start.mockRejectedValueOnce(new Error('no T3 Code project matches this path'));
    const unadded = await fetch(`${baseUrl}/api/t3/demo/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: randomUUID(),
        requestId: randomUUID(),
        text: '测试消息',
        model: 'gemini-4-neon',
        effort: 'high',
        previousRunId: null,
      }),
    });
    expect(unadded.status).toBe(409);
    const errBody = await unadded.json();
    expect(errBody.error).toContain('T3 Code');
  });

  it('serves /runs overview and honors DR_CLAW_T3_REMOTE_ACCESS=tailnet for *.ts.net origins', async () => {
    t3CliMock.probe.mockResolvedValue('v0.1.17');

    // In default local mode, *.ts.net origin is rejected
    const blocked = await fetch(`${baseUrl}/api/t3/demo/runs`, {
      headers: { Origin: 'https://research-host.tail1234.ts.net' },
    });
    expect(blocked.status).toBe(403);

    // In tailnet mode, *.ts.net HTTPS origin is accepted for the primary user
    const prev = process.env.DR_CLAW_T3_REMOTE_ACCESS;
    process.env.DR_CLAW_T3_REMOTE_ACCESS = 'tailnet';
    try {
      const allowed = await fetch(`${baseUrl}/api/t3/demo/runs`, {
        headers: { Origin: 'https://research-host.tail1234.ts.net' },
      });
      expect(allowed.status).toBe(200);
      const data = await allowed.json();
      expect(data.available).toBe(true);
      expect(data.remoteAccessMode).toBe('tailnet');
      expect(data.runs).toEqual([]);

      // Public origin still rejected even in tailnet mode
      const evil = await fetch(`${baseUrl}/api/t3/demo/runs`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(evil.status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.DR_CLAW_T3_REMOTE_ACCESS;
      else process.env.DR_CLAW_T3_REMOTE_ACCESS = prev;
    }
  });
});
