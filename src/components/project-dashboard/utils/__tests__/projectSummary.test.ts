import { describe, expect, it } from 'vitest';
import { projectSessions, projectSummary, sortProjects } from '../projectSummary';
import {
  extractGoalFromMarkdown,
  findGoalFallbackPath,
  flattenFiles,
  mergeOverviewSessions,
  selectOutputFiles,
} from '../overviewData';
import type { Project } from '../../../../types/app';
const project = (extra: Partial<Project> = {}): Project => ({ name: 'research', displayName: 'Research', fullPath: '/work/research', ...extra });

describe('project workbench summaries', () => {
  it('distinguishes absent plan data from measured zero progress', () => {
    expect(projectSummary(project())).toMatchObject({ total: null, completed: null, progress: null });
    expect(projectSummary(project({ taskmaster: { metadata: { taskCount: 5, completed: 0 } } }))).toMatchObject({ total: 5, completed: 0, progress: 0 });
  });
  it('rejects non-finite and negative progress data', () => {
    expect(projectSummary(project({ taskmaster: { metadata: { completionPercentage: NaN, completed: -1 } } }))).toMatchObject({ progress: null, completed: null });
  });
  it('uses all providers and retains provider identity when finding the most recent session', () => {
    const sessions = projectSessions(project({ sessions: [{ id: 'claude', updated_at: '2026-10-01' }], codexSessions: [{ id: 'codex', lastActivity: '2026-10-20' }], nanoSessions: [{ id: 'nano', createdAt: 'invalid' }] }));
    expect(sessions.map(session => [session.id, session.__provider])).toEqual([['codex', 'codex'], ['claude', 'claude'], ['nano', 'nano']]);
  });
  it('prioritizes blocked work and active work without mutating project order', () => {
    const projects = [project({ name: 'recent', createdAt: '2026-10-20' }), project({ name: 'running', sessions: [{ id: 'active' }] }), project({ name: 'blocked', taskmaster: { status: 'blocked' } })];
    expect(sortProjects(projects, new Set(['active'])).map(p => p.name)).toEqual(['blocked', 'running', 'recent']);
    expect(projects[0].name).toBe('recent');
  });
  it('prioritizes an active retry over an older failed run and ignores cancelled work', () => {
    expect(projectSummary(project(), new Set(), { state: 'ready', activeRun: { status: 'running' }, latestRun: { status: 'failed' } })).toMatchObject({ running: true, needsAttention: false });
    expect(projectSummary(project(), new Set(), { state: 'ready', latestRun: { status: 'cancelled' } })).toMatchObject({ running: false, needsAttention: false });
    expect(projectSummary(project(), new Set(), { state: 'error', latestRun: { status: 'failed' } })).toMatchObject({ running: false, needsAttention: false });
  });
  it('derives percentage from available task counts and caps over-complete metadata', () => {
    expect(projectSummary(project({ taskmaster: { metadata: { taskCount: 4, completed: 1 } } })).progress).toBe(25);
    expect(projectSummary(project({ taskmaster: { metadata: { completionPercentage: 120 } } })).progress).toBe(100);
  });
  it('does not invent last activity for projects with no dates', () => {
    expect(projectSummary(project()).lastActivity).toBe(0);
  });
});

describe('research file evidence', () => {
  it('flattens actual files and strips only the project root prefix', () => {
    expect(flattenFiles([{ name: 'Publication', path: '/work/research/Publication', type: 'directory', children: [{ name: 'paper.md', path: '/work/research/Publication/paper.md', type: 'file' }] }], '/work/research')).toEqual([{ name: 'paper.md', path: '/work/research/Publication/paper.md', relativePath: 'Publication/paper.md', modified: undefined }]);
  });
  it('handles missing children and Windows paths without inventing files', () => {
    expect(flattenFiles([{ name: 'empty', path: 'C:\\work\\empty', type: 'directory' }], 'C:\\work')).toEqual([]);
    expect(flattenFiles([{ name: 'result.csv', path: 'C:\\work\\Experiment\\result.csv', type: 'file' }], 'C:\\work')[0].relativePath).toBe('Experiment/result.csv');
  });

  it('prefers standard stage directories over general workspace files', () => {
    const result = selectOutputFiles([
      { name: 'draft.docx', path: '/w/draft.docx', relativePath: 'draft.docx', modified: 300 },
      { name: 'paper.tex', path: '/w/Publication/paper.tex', relativePath: 'Publication/paper.tex', modified: 200 },
      { name: 'ignore.py', path: '/w/Experiment/node_modules/ignore.py', relativePath: 'Experiment/node_modules/ignore.py', modified: 500 },
    ]);
    expect(result.filesSource).toBe('stage');
    expect(result.files.map(f => f.relativePath)).toEqual(['Publication/paper.tex']);
  });

  it('falls back to workspace research files for existing non-pipeline projects and prioritizes deliverables', () => {
    const result = selectOutputFiles([
      { name: 'manuscript.docx', path: '/w/03_论文版本/当前稿/manuscript.docx', relativePath: '03_论文版本/当前稿/manuscript.docx', modified: 200 },
      { name: '~$manuscript.docx', path: '/w/03_论文版本/当前稿/~$manuscript.docx', relativePath: '03_论文版本/当前稿/~$manuscript.docx', modified: 950 },
      { name: 'slides.pptx', path: '/w/04_学术汇报/slides.pptx', relativePath: '04_学术汇报/slides.pptx', modified: 350 },
      { name: 'fig1.png', path: '/w/figures/fig1.png', relativePath: 'figures/fig1.png', modified: 400 },
      { name: 'sim.py', path: '/w/code/sim.py', relativePath: 'code/sim.py', modified: 300 },
      { name: 'refs.bib', path: '/w/refs.bib', relativePath: 'refs.bib', modified: 100 },
      { name: 'rule.md', path: '/w/规则/结果分析.md', relativePath: '规则/结果分析.md', modified: 999 },
      { name: 'README.md', path: '/w/01_实验/.pytest_cache/README.md', relativePath: '01_实验/.pytest_cache/README.md', modified: 999 },
      { name: 'debug.log', path: '/w/debug.log', relativePath: 'debug.log', modified: 900 },
      { name: '.env.md', path: '/w/.env.md', relativePath: '.env.md', modified: 900 },
      { name: 'skill.md', path: '/w/.agents/skills/skill.md', relativePath: '.agents/skills/skill.md', modified: 900 },
      { name: 'cache.py', path: '/w/__pycache__/cache.py', relativePath: '__pycache__/cache.py', modified: 900 },
      { name: 'brief.md', path: '/w/.pipeline/docs/brief.md', relativePath: '.pipeline/docs/brief.md', modified: 900 },
    ]);
    expect(result.filesSource).toBe('workspace');
    // Code and agent rules stay in the file tree; outputs are deliverables.
    expect(result.files.map(f => f.relativePath)).toEqual([
      '03_论文版本/当前稿/manuscript.docx',
      '04_学术汇报/slides.pptx',
      'figures/fig1.png',
      'refs.bib',
    ]);
  });

  it('picks root goal fallback docs in priority order and extracts clean summary text', () => {
    expect(findGoalFallbackPath([
      { name: 'CLAUDE.md', path: '/w/CLAUDE.md', relativePath: 'CLAUDE.md' },
      { name: 'README.md', path: '/w/sub/README.md', relativePath: 'sub/README.md' },
      { name: 'AGENTS.md', path: '/w/AGENTS.md', relativePath: 'AGENTS.md' },
    ])).toBe('AGENTS.md');

    const md = `---
title: test
---
<!-- comment -->
[![badge](https://img.shields.io/badge/a-b)](https://example.com)

# Bus-Metro Coordination Model

This study optimizes **feeder bus** headways and [transfer spacing](https://example.com) under demand uncertainty.
\`\`\`python
print("ignore code")
\`\`\`
`;
    expect(extractGoalFromMarkdown(md)).toBe(
      'Bus-Metro Coordination Model This study optimizes feeder bus headways and transfer spacing under demand uncertainty.',
    );
  });

  it('merges native and top-level T3 sessions by recency while filtering subagent and archived threads', () => {
    const merged = mergeOverviewSessions(
      [
        { id: 'native-old', __provider: 'claude', title: 'Old native chat', updated_at: '2026-12-16T10:00:00Z' },
        { id: 'native-new', __provider: 'codex', title: 'Recent native chat', updated_at: '2026-12-16T14:00:00Z' },
      ],
      [
        { id: 't3-latest', title: 'Cross-model analysis', updatedAt: '2026-12-16T16:00:00Z', model: 'gemini-4-neon', effort: 'medium' },
        { id: 't3-mid', title: 'Earlier T3 thread', updatedAt: '2026-12-16T12:00:00Z', model: 'claude-sonnet-5-5', effort: 'high' },
        { id: 't3-sub', title: 'Worker subagent', updatedAt: '2026-12-16T18:00:00Z', model: 'gemini-4-carbon', effort: 'low', isSubagent: true },
        { id: 't3-arch', title: 'Archived thread', updatedAt: '2026-12-16T19:00:00Z', model: 'gpt-5.4', effort: 'high', archived: true },
      ],
      'New Session',
    );
    expect(merged.map(item => [item.kind, item.title, item.subtitle])).toEqual([
      ['t3', 'Cross-model analysis', 'T3 · gemini-4-neon'],
      ['native', 'Recent native chat', 'codex'],
      ['t3', 'Earlier T3 thread', 'T3 · claude-sonnet-5-5'],
      ['native', 'Old native chat', 'claude'],
    ]);
  });
});
