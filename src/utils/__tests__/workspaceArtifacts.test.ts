import { describe, expect, it } from 'vitest';
import {
  dedupeFigureFormats,
  groupWorkspaceArtifacts,
  isWorkspaceArtifact,
  pathWithinGroup,
  selectWorkspaceArtifacts,
  workspaceGroupOf,
} from '../workspaceArtifacts';

const f = (relativePath: string) => ({ relativePath });

describe('workspace artifacts', () => {
  it('keeps deliverables and drops rules, agent docs, old versions, trial runs and code', () => {
    const keep = [
      '03_论文版本/当前稿/稿件.docx',
      '01_论文已采用实验/图03_站距与运营速度/output/论文基准/figures/figure03.png',
      '01_论文已采用实验/图03_站距与运营速度/output/论文基准/csv/01_speed.csv',
      '04_核心文献精读/精读笔记.md',
      '决策记录.tsv',
      'refs.bib',
    ];
    const drop = [
      '规则/结果分析.md',
      'docs/rules/a.md',
      'AGENTS.md',
      'AGENTS_论文写作.md',
      '03_论文版本/当前稿/README.md',
      'CLAUDE.md',
      '本地导航.md',
      '02_探索中实验/历史版本/旧图.png',
      '01_论文已采用实验/图03/output/调参试跑/n500/figure03.png',
      '01_实验/old/result.csv',
      '01_实验/公共模型/model.py',
      'notebook.ipynb',
      '.pipeline/docs/brief.md',
      '01_实验/.pytest_cache/README.md',
      '03_论文版本/当前稿/~$稿件.docx',
      'node_modules/pkg/readme.md',
      'data.json',
    ];
    for (const path of keep) expect(isWorkspaceArtifact(path), path).toBe(true);
    for (const path of drop) expect(isWorkspaceArtifact(path), path).toBe(false);
  });

  it('does not mistake folder names that merely contain a noise word', () => {
    expect(isWorkspaceArtifact('holdout/result.csv')).toBe(true);
    expect(isWorkspaceArtifact('golden/figure.png')).toBe(true);
  });

  it('keeps one image per figure, preferring PNG over SVG', () => {
    const files = [
      f('a/figures/figure03.svg'),
      f('a/figures/figure03.png'),
      f('a/figures/figure04.svg'),
      f('a/figures/figure03.csv'),
      f('b/figures/figure03.svg'),
    ];
    expect(dedupeFigureFormats(files).map(x => x.relativePath)).toEqual([
      'a/figures/figure03.png',
      'a/figures/figure04.svg',
      'a/figures/figure03.csv',
      'b/figures/figure03.svg',
    ]);
  });

  it('groups by top-level folder in natural order with root files last', () => {
    const files = selectWorkspaceArtifacts([
      f('决策记录.tsv'),
      f('10_汇报/slides.pptx'),
      f('03_论文版本/当前稿/稿件.docx'),
      f('01_实验/图03/figure03.png'),
      f('01_实验/图03/figure03.svg'),
      f('AGENTS.md'),
    ]);
    const groups = groupWorkspaceArtifacts(files);
    expect(groups.map(g => [g.name, g.files.length])).toEqual([
      ['01_实验', 1],
      ['03_论文版本', 1],
      ['10_汇报', 1],
      ['', 1],
    ]);
    expect(workspaceGroupOf('决策记录.tsv')).toBe('');
    expect(pathWithinGroup('03_论文版本/当前稿/稿件.docx')).toBe('当前稿/稿件.docx');
    expect(pathWithinGroup('决策记录.tsv')).toBe('决策记录.tsv');
  });
});
