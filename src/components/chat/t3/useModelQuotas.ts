import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../utils/api';

export interface UsageWindow {
  id: string;
  label: string;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetsAt: string | null;
  resetSinceObserved: boolean;
}

export interface ProviderUsageEntry {
  provider: 'claude' | 'codex' | 'gemini';
  account: string | null;
  plan: string | null;
  status: 'ok' | 'unavailable' | 'error';
  reasonCode: string | null;
  source: 'live' | 'session-log' | null;
  observedAt: string | null;
  windows: UsageWindow[];
}

export type QuotaSeverity = 'ok' | 'warn' | 'depleted' | 'unknown';

export interface ProviderQuotaSummary {
  canonicalProvider: 'claude' | 'codex' | 'gemini' | null;
  status: 'ok' | 'unavailable' | 'error' | 'unknown';
  severity: QuotaSeverity;
  minRemaining: number | null;
  compactText: string;
  detailText: string;
  entry: ProviderUsageEntry | null;
}

const SHARED_CACHE_TTL_MS = 30_000;
let sharedCache: { at: number; providers: ProviderUsageEntry[] } | null = null;
let sharedInFlight: Promise<ProviderUsageEntry[]> | null = null;

export function mapToUsageProvider(provider?: string | null, model?: string | null): 'claude' | 'codex' | 'gemini' | null {
  const src = `${provider || ''} ${model || ''}`.toLowerCase();
  if (src.includes('claude') || src.includes('anthropic')) return 'claude';
  if (src.includes('codex') || src.includes('gpt') || src.includes('openai')) return 'codex';
  if (src.includes('gemini') || src.includes('antigravity') || src.includes('google')) return 'gemini';
  return null;
}

export function formatResetTime(iso: string | null, isZh: boolean, nowMs = Date.now()): string {
  if (!iso) return '';
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return '';
  const diffMs = target - nowMs;
  if (diffMs <= 0) return isZh ? '即将重置' : 'resetting soon';
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return isZh ? `${mins} 分钟后重置` : `resets in ${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return isZh
      ? remMins > 0 ? `${hours} 小时 ${remMins} 分后重置` : `${hours} 小时后重置`
      : remMins > 0 ? `resets in ${hours}h ${remMins}m` : `resets in ${hours}h`;
  }
  const days = Math.round(hours / 24);
  return isZh ? `${days} 天后重置` : `resets in ${days}d`;
}

export function summarizeProviderQuota(
  providers: ProviderUsageEntry[] | null,
  provider?: string | null,
  model?: string | null,
  isZh = true,
  nowMs = Date.now(),
): ProviderQuotaSummary {
  const canonical = mapToUsageProvider(provider, model);
  if (!canonical) {
    return {
      canonicalProvider: null,
      status: 'unknown',
      severity: 'unknown',
      minRemaining: null,
      compactText: '',
      detailText: '',
      entry: null,
    };
  }

  const entry = providers?.find((item) => item.provider === canonical) ?? null;

  if (canonical === 'gemini' && (!entry || entry.status !== 'ok')) {
    const text = isZh ? '暂不支持实时查额度' : 'Live quota unavailable';
    return {
      canonicalProvider: 'gemini',
      status: 'unavailable',
      severity: 'unknown',
      minRemaining: null,
      compactText: text,
      detailText: isZh
        ? 'Antigravity / Gemini 未公开剩余额度查询接口，触限时将在对话中提示重置时间。'
        : 'Antigravity / Gemini does not expose a live quota API; rate limits are reported on error.',
      entry,
    };
  }

  if (!entry) {
    return {
      canonicalProvider: canonical,
      status: 'unknown',
      severity: 'unknown',
      minRemaining: null,
      compactText: isZh ? '额度加载中…' : 'Loading quota…',
      detailText: '',
      entry: null,
    };
  }

  if (entry.status !== 'ok') {
    const unavailable = isZh ? '暂无法读取额度' : 'Quota unavailable';
    return {
      canonicalProvider: canonical,
      status: entry.status,
      severity: 'unknown',
      minRemaining: null,
      compactText: unavailable,
      detailText: entry.reasonCode || unavailable,
      entry,
    };
  }

  const primaryWindows = entry.windows.slice(0, 2);
  const numericRemaining = primaryWindows
    .filter((w) => !w.resetSinceObserved && typeof w.remainingPercent === 'number')
    .map((w) => w.remainingPercent as number);
  const minRemaining = numericRemaining.length > 0 ? Math.min(...numericRemaining) : null;

  let severity: QuotaSeverity = 'ok';
  if (minRemaining !== null) {
    if (minRemaining <= 0) severity = 'depleted';
    else if (minRemaining <= 20) severity = 'warn';
  }

  const parts = primaryWindows.map((w) => {
    if (w.resetSinceObserved) {
      return isZh ? `${w.label} 已重置` : `${w.label} reset`;
    }
    const pct = w.remainingPercent !== null ? `${Math.round(w.remainingPercent)}%` : '?';
    return isZh ? `${w.label} 剩 ${pct}` : `${w.label} ${pct} left`;
  });

  const depletedWindow = primaryWindows.find(
    (w) => !w.resetSinceObserved && w.remainingPercent !== null && w.remainingPercent <= 0 && w.resetsAt,
  );
  const resetHint = depletedWindow?.resetsAt ? formatResetTime(depletedWindow.resetsAt, isZh, nowMs) : '';

  const compactText = parts.length > 0
    ? resetHint
      ? `${parts.join(' · ')}（${resetHint}）`
      : parts.join(' · ')
    : (isZh ? '额度正常' : 'Quota available');

  return {
    canonicalProvider: canonical,
    status: 'ok',
    severity,
    minRemaining,
    compactText,
    detailText: resetHint || compactText,
    entry,
  };
}

async function fetchSubscriptionQuotas(forceRefresh = false): Promise<ProviderUsageEntry[]> {
  if (!forceRefresh && sharedCache && Date.now() - sharedCache.at < SHARED_CACHE_TTL_MS) {
    return sharedCache.providers;
  }
  if (!forceRefresh && sharedInFlight) {
    return sharedInFlight;
  }

  const req = (async () => {
    const res = await api.subscriptionUsage(forceRefresh);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const providers: ProviderUsageEntry[] = Array.isArray(data?.providers) ? data.providers : [];
    sharedCache = { at: Date.now(), providers };
    return providers;
  })();

  sharedInFlight = req;
  try {
    return await req;
  } finally {
    if (sharedInFlight === req) {
      sharedInFlight = null;
    }
  }
}

export function useModelQuotas() {
  const [providers, setProviders] = useState<ProviderUsageEntry[] | null>(() => sharedCache?.providers ?? null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSubscriptionQuotas(force);
      setProviders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quota');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!providers) {
      void refresh(false);
    }
  }, [providers, refresh]);

  return { providers, loading, error, refresh };
}
