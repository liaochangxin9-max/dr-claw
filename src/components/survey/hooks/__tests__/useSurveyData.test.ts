import { describe, expect, it } from 'vitest';
import { flattenSurveyFiles } from '../useSurveyData';

describe('flattenSurveyFiles', () => {
  it('prefers Survey/ and Research/ when standard pipeline literature exists', () => {
    const files = flattenSurveyFiles(
      [
        {
          name: 'Survey',
          type: 'directory',
          children: [
            { name: 'daganzo.pdf', type: 'file', path: '/proj/Survey/references/daganzo.pdf' },
            { name: 'synthesis.md', type: 'file', path: '/proj/Survey/reports/synthesis.md' },
            { name: 'citation-graph.mmd', type: 'file', path: '/proj/Survey/citation-graph.mmd' },
          ],
        },
        {
          name: '04_核心文献精读',
          type: 'directory',
          children: [
            { name: 'other.pdf', type: 'file', path: '/proj/04_核心文献精读/other.pdf' },
          ],
        },
      ],
      '/proj',
    );
    expect(files.map((f) => [f.relativePath, f.category])).toEqual([
      ['Survey/citation-graph.mmd', 'graphs'],
      ['Survey/references/daganzo.pdf', 'papers'],
      ['Survey/reports/synthesis.md', 'reports'],
    ]);
  });

  it('falls back to existing Chinese literature folders when Survey/ is absent', () => {
    const files = flattenSurveyFiles(
      [
        {
          name: '04_核心文献精读',
          type: 'directory',
          children: [
            { name: 'Daganzo_2010.pdf', type: 'file', path: 'D:\\proj\\04_核心文献精读\\Daganzo_2010.pdf' },
            { name: '文献对照表.md', type: 'file', path: 'D:\\proj\\04_核心文献精读\\文献对照表.md' },
            { name: 'Daganzo_精读.md', type: 'file', path: 'D:\\proj\\04_核心文献精读\\Daganzo_精读.md' },
            { name: 'method-map.mmd', type: 'file', path: 'D:\\proj\\04_核心文献精读\\method-map.mmd' },
          ],
        },
        {
          name: '04_学术汇报',
          type: 'directory',
          children: [
            { name: 'slides.pdf', type: 'file', path: 'D:\\proj\\04_学术汇报\\slides.pdf' },
          ],
        },
        {
          name: '.pytest_cache',
          type: 'directory',
          children: [
            { name: 'README.md', type: 'file', path: 'D:\\proj\\.pytest_cache\\README.md' },
          ],
        },
      ],
      'D:\\proj',
    );

    const actual = files.map((f) => [f.relativePath, f.category, f.previewKind]);
    expect(actual).toHaveLength(4);
    expect(actual).toEqual(
      expect.arrayContaining([
        ['04_核心文献精读/Daganzo_2010.pdf', 'papers', 'pdf'],
        ['04_核心文献精读/Daganzo_精读.md', 'notes', 'markdown'],
        ['04_核心文献精读/method-map.mmd', 'graphs', 'mermaid'],
        ['04_核心文献精读/文献对照表.md', 'reports', 'markdown'],
      ]),
    );
  });
});
