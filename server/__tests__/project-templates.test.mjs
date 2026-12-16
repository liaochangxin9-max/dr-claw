import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  TEMPLATE_MARKER,
  hasUserRuleFiles,
  resolveSnippets,
  writePipelineGuide,
  writeProjectTemplates,
} from '../templates/index.js';

let projectDir;

beforeEach(async () => {
  projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'drclaw-templates-'));
});

afterEach(async () => {
  await fs.rm(projectDir, { recursive: true, force: true });
});

const exists = (rel) => fs.access(path.join(projectDir, rel)).then(() => true).catch(() => false);

describe('project templates', () => {
  it('resolves snippets nested inside snippets', async () => {
    const out = await resolveSnippets('{{RESEARCH-WORKFLOW}}');
    expect(out).not.toMatch(/\{\{[A-Z_-]+\}\}/);
    expect(out).toContain('计算与求解器守卫');
    expect(out).toContain('可读取的项目外路径');
  });

  it('writes root rule files with the marker in a new project', async () => {
    await writeProjectTemplates(projectDir);
    for (const rel of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', path.join('.cursor', 'rules', 'project.md')]) {
      const content = await fs.readFile(path.join(projectDir, rel), 'utf-8');
      expect(content).toContain(TEMPLATE_MARKER);
      expect(content).not.toMatch(/\{\{[A-Z_-]+\}\}/);
    }
    // No .pipeline yet, so no guide and no .pipeline folder.
    expect(await exists('.pipeline')).toBe(false);
  });

  it('leaves a project with its own AGENTS.md untouched at the root', async () => {
    await fs.writeFile(path.join(projectDir, 'AGENTS.md'), '# my own rules\n', 'utf-8');
    expect(await hasUserRuleFiles(projectDir)).toBe(true);
    await writeProjectTemplates(projectDir);
    expect(await fs.readFile(path.join(projectDir, 'AGENTS.md'), 'utf-8')).toBe('# my own rules\n');
    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('GEMINI.md')).toBe(false);
    expect(await exists('.cursor')).toBe(false);
  });

  it('does not treat its own generated files as user rules', async () => {
    await writeProjectTemplates(projectDir);
    expect(await hasUserRuleFiles(projectDir)).toBe(false);
  });

  it('writes and refreshes the pipeline guide only when .pipeline exists', async () => {
    await writePipelineGuide(projectDir);
    expect(await exists('.pipeline')).toBe(false);

    await fs.mkdir(path.join(projectDir, '.pipeline'));
    await writePipelineGuide(projectDir);
    const guidePath = path.join(projectDir, '.pipeline', 'AGENT_GUIDE.md');
    const first = await fs.readFile(guidePath, 'utf-8');
    expect(first).toContain(TEMPLATE_MARKER);

    await fs.writeFile(guidePath, 'stale', 'utf-8');
    await writePipelineGuide(projectDir);
    expect(await fs.readFile(guidePath, 'utf-8')).toBe(first);
  });
});
