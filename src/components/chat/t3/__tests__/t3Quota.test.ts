import { describe, expect, it } from 'vitest';
import {
  displayWindowLabel,
  formatResetTime,
  mapToUsageProvider,
  selectModelWindows,
  summarizeProviderQuota,
  type ProviderUsageEntry,
} from '../useModelQuotas';

const sampleProviders: ProviderUsageEntry[] = [
  {
    provider: 'claude',
    account: 'user@example.com',
    plan: 'max',
    status: 'ok',
    reasonCode: null,
    source: 'live',
    observedAt: '2026-12-17T02:00:00Z',
    windows: [
      { id: 'five_hour', label: '5h', usedPercent: 100, remainingPercent: 0, resetsAt: '2026-12-17T04:10:00Z', resetSinceObserved: false },
      { id: 'seven_day', label: '7d', usedPercent: 45, remainingPercent: 55, resetsAt: '2026-12-20T00:00:00Z', resetSinceObserved: false },
    ],
  },
  {
    provider: 'codex',
    account: 'user@example.com',
    plan: 'plus',
    status: 'ok',
    reasonCode: null,
    source: 'session-log',
    observedAt: '2026-12-17T01:30:00Z',
    windows: [
      { id: 'primary', label: '5h', usedPercent: 85, remainingPercent: 15, resetsAt: '2026-12-17T06:21:00Z', resetSinceObserved: false },
      { id: 'secondary', label: '7d', usedPercent: 36, remainingPercent: 64, resetsAt: '2026-12-22T00:00:00Z', resetSinceObserved: false },
    ],
  },
  {
    provider: 'gemini',
    account: null,
    plan: null,
    status: 'unavailable',
    reasonCode: 'provider_unsupported',
    source: null,
    observedAt: null,
    windows: [],
  },
];

describe('T3 model quota helpers', () => {
  it('maps T3 provider instance IDs and models to subscription usage providers', () => {
    expect(mapToUsageProvider('claudeAgent', 'claude-sonnet-5-5')).toBe('claude');
    expect(mapToUsageProvider('codex', 'gpt-6.3-astra')).toBe('codex');
    expect(mapToUsageProvider('antigravity', 'gemini-4-neon')).toBe('gemini');
    expect(mapToUsageProvider('unknown', 'custom')).toBeNull();
  });

  it('summarizes depleted Claude quota with reset hint and warn Codex quota', () => {
    const now = Date.parse('2026-12-17T02:40:00Z');
    const claude = summarizeProviderQuota(sampleProviders, 'claudeAgent', 'claude-sonnet-5-5', true, now);
    expect(claude.severity).toBe('depleted');
    expect(claude.minRemaining).toBe(0);
    expect(claude.compactText).toContain('5 小时 剩 0%');
    expect(claude.compactText).toContain('重置');

    const codex = summarizeProviderQuota(sampleProviders, 'codex', 'gpt-6.3-astra', true, now);
    expect(codex.severity).toBe('warn');
    expect(codex.minRemaining).toBe(15);
    expect(codex.compactText).toContain('5 小时 剩 15%');
    expect(codex.compactText).toContain('每周 剩 64%');

    const codexEn = summarizeProviderQuota(sampleProviders, 'codex', 'gpt-6.3-astra', false, now);
    expect(codexEn.compactText).toContain('5h 15% left');
  });

  it('says plainly when the Antigravity CLI is missing instead of guessing', () => {
    const geminiZh = summarizeProviderQuota(sampleProviders, 'antigravity', 'gemini-4-neon', true);
    expect(geminiZh.status).toBe('unavailable');
    expect(geminiZh.severity).toBe('unknown');
    expect(geminiZh.compactText).toContain('Antigravity');

    const geminiEn = summarizeProviderQuota(sampleProviders, 'antigravity', 'gemini-4-neon', false);
    expect(geminiEn.compactText).toContain('not found');
  });

  it('reads Antigravity quota per model group, including Claude/GPT run through Antigravity', () => {
    const live: ProviderUsageEntry[] = [
      ...sampleProviders.slice(0, 2),
      {
        provider: 'gemini',
        account: null,
        plan: 'antigravity',
        status: 'ok',
        reasonCode: null,
        source: 'live',
        observedAt: '2026-12-17T02:00:00Z',
        windows: [
          { id: 'gemini-5h', label: 'Gemini 5h', group: 'gemini', usedPercent: 0, remainingPercent: 100, resetsAt: null, resetSinceObserved: false },
          { id: 'gemini-weekly', label: 'Gemini 7d', group: 'gemini', usedPercent: 52, remainingPercent: 48, resetsAt: null, resetSinceObserved: false },
          { id: '3p-5h', label: 'Claude/GPT 5h', group: 'thirdParty', usedPercent: 90, remainingPercent: 10, resetsAt: null, resetSinceObserved: false },
          { id: '3p-weekly', label: 'Claude/GPT 7d', group: 'thirdParty', usedPercent: 0, remainingPercent: 100, resetsAt: null, resetSinceObserved: false },
        ],
      },
    ];
    expect(mapToUsageProvider('antigravity', 'claude-opus-5-5')).toBe('gemini');

    const gemini = summarizeProviderQuota(live, 'antigravity', 'gemini-4-neon', true);
    expect(gemini.minRemaining).toBe(48);
    expect(gemini.compactText).toBe('Gemini 5 小时 剩 100% · Gemini 每周 剩 48%');

    const claudeViaAgy = summarizeProviderQuota(live, 'antigravity', 'claude-opus-5-5', true);
    expect(claudeViaAgy.minRemaining).toBe(10);
    expect(claudeViaAgy.severity).toBe('warn');

    expect(selectModelWindows(live[2].windows, null)).toHaveLength(4);
    expect(selectModelWindows(live[0].windows, 'claude-opus-5-5')).toHaveLength(2);
    expect(displayWindowLabel('7d Opus', true)).toBe('每周 Opus');
  });

  it('formats reset time cleanly across minutes, hours, and days', () => {
    const now = Date.parse('2026-12-17T02:00:00Z');
    expect(formatResetTime('2026-12-17T02:25:00Z', true, now)).toBe('25 分钟后重置');
    expect(formatResetTime('2026-12-17T04:30:00Z', true, now)).toBe('2 小时 30 分后重置');
    expect(formatResetTime('2026-12-17T04:30:00Z', false, now)).toBe('resets in 2h 30m');
  });
});
