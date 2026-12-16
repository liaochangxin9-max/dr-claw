import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Transportation research paper feed (zero-quota)', () => {
  it('registers transport_journals first and uses transport presets for arXiv/GitHub/X/XHS', () => {
    const src = readFileSync(path.resolve('server/routes/news.js'), 'utf8');
    expect(src).toContain('transport_journals:');
    expect(src).toContain('search_transport_journals.py');
    expect(src).toContain('0041-1655 | Transportation Science');
    expect(src).toContain('Public Transit & Rail');
    expect(src).toContain('math.OC,cs.SY,physics.soc-ph,stat.AP,cs.AI,cs.LG');
  });

  it('reconstructs OpenAlex inverted abstracts, parses ISSNs, and scores papers locally', () => {
    const pyCode = [
      'import json, sys',
      'sys.path.insert(0, r"server/scripts/research-news")',
      'import search_transport_journals as m',
      'abs_text = m.reconstruct_abstract({"Bus": [0], "headway": [1], "optimization": [2]})',
      'issns = m.parse_issns("0041-1655 | TS" + chr(10) + "0191-2615 | TRB" + chr(10) + "bad-token", {})',
      'works = [{"id": "W1", "title": "Bus headway optimization for metro feeder transit", "publication_date": "2026-12-15", "cited_by_count": 4, "doi": "https://doi.org/10.1000/test", "primary_location": {"source": {"display_name": "Transportation Science"}}, "authorships": [{"author": {"display_name": "A. Author"}}], "abstract_inverted_index": {"Feeder": [0], "bus": [1], "headway": [2]}}]',
      'domains = {"Public Transit": {"keywords": ["bus", "headway", "feeder"], "arxiv_categories": [], "priority": 5}}',
      'scored = m.normalize_and_score(works, domains, 5)',
      'print(json.dumps({"abs_text": abs_text, "issns": issns, "count": len(scored), "first": scored[0]}))',
    ].join('\n');

    const res = spawnSync('python', ['-c', pyCode], { encoding: 'utf8' });
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout.trim());
    expect(out.abs_text).toBe('Bus headway optimization');
    expect(out.issns).toEqual(['0041-1655', '0191-2615']);
    expect(out.count).toBe(1);
    expect(out.first.categories).toEqual(['Transportation Science']);
    expect(out.first.matched_domain).toBe('Public Transit');
    expect(out.first.matched_keywords).toEqual(expect.arrayContaining(['bus', 'headway']));
    expect(out.first.final_score).toBeGreaterThan(5);
  });
});
