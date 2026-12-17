import { useEffect, useRef, useState } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import {
  displayWindowLabel,
  formatResetTime,
  summarizeProviderQuota,
  type ProviderUsageEntry,
  type QuotaSeverity,
} from './useModelQuotas';

interface T3QuotaPopoverProps {
  providers: ProviderUsageEntry[] | null;
  loading: boolean;
  error: string | null;
  updatedAt?: number | null;
  activeProvider?: string | null;
  activeModel?: string | null;
  isZh: boolean;
  onRefresh: () => void;
}

const PROVIDER_DISPLAY: Record<'claude' | 'codex' | 'gemini', { zh: string; en: string }> = {
  claude: { zh: 'Claude（订阅额度）', en: 'Claude (Plan Quota)' },
  codex: { zh: 'Codex（订阅额度）', en: 'Codex (Plan Quota)' },
  gemini: { zh: 'Antigravity（Gemini 与 Claude/GPT）', en: 'Antigravity (Gemini and Claude/GPT)' },
};

function severityBadgeClass(severity: QuotaSeverity): string {
  if (severity === 'depleted') {
    return 'border-destructive/40 bg-destructive/10 text-destructive';
  }
  if (severity === 'warn') {
    return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  if (severity === 'ok') {
    return 'border-border/80 bg-card text-foreground';
  }
  return 'border-border/70 bg-card text-muted-foreground';
}

function progressBarClass(remaining: number): string {
  if (remaining <= 0) return 'bg-destructive';
  if (remaining <= 20) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-emerald-600 dark:bg-emerald-400';
}

export default function T3QuotaPopover({
  providers,
  loading,
  error,
  updatedAt = null,
  activeProvider,
  activeModel,
  isZh,
  onRefresh,
}: T3QuotaPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeSummary = summarizeProviderQuota(providers, activeProvider, activeModel, isZh);

  // If active model is Gemini (no live quota), check if either Claude or Codex is depleted to show subtle badge
  const claudeSummary = summarizeProviderQuota(providers, 'claude', null, isZh);
  const codexSummary = summarizeProviderQuota(providers, 'codex', null, isZh);

  const buttonSeverity: QuotaSeverity =
    activeSummary.minRemaining !== null
      ? activeSummary.severity
      : claudeSummary.severity === 'depleted' || codexSummary.severity === 'depleted'
        ? 'warn'
        : 'unknown';

  const pillLabel = (() => {
    if (loading && !providers) return isZh ? '额度…' : 'Quota…';
    if (activeSummary.minRemaining !== null) {
      return isZh
        ? `额度 ${Math.round(activeSummary.minRemaining)}%`
        : `Quota ${Math.round(activeSummary.minRemaining)}%`;
    }
    return isZh ? '模型额度' : 'Quotas';
  })();

  const orderedKeys: Array<'claude' | 'codex' | 'gemini'> = ['claude', 'codex', 'gemini'];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        title={isZh ? '查看各模型剩余额度与重置时间' : 'View remaining model quotas and reset times'}
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors hover:bg-muted ${severityBadgeClass(buttonSeverity)}`}
      >
        <Gauge className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline tabular-nums">{pillLabel}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-[min(340px,calc(100vw-1.5rem))] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/70">
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-foreground">
                {isZh ? '模型剩余额度' : 'Model Remaining Quotas'}
              </span>
              {updatedAt && (
                <span className="block text-[10px] tabular-nums text-muted-foreground">
                  {loading
                    ? (isZh ? '正在向各家查询…' : 'Checking with providers…')
                    : isZh
                      ? `更新于 ${new Date(updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                      : `Updated ${new Date(updatedAt).toLocaleTimeString()}`}
                </span>
              )}
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              <span>{isZh ? '刷新' : 'Refresh'}</span>
            </button>
          </div>

          {error && (
            <div role="alert" className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              {isZh ? `额度读取失败：${error}` : `Failed to load quotas: ${error}`}
            </div>
          )}

          <div className="mt-2.5 space-y-2.5">
            {orderedKeys.map((key) => {
              const summary = summarizeProviderQuota(providers, key, null, isZh);
              const entry = summary.entry;
              return (
                <div key={key} className="rounded-lg border border-border/60 bg-card/70 px-2.5 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      {isZh ? PROVIDER_DISPLAY[key].zh : PROVIDER_DISPLAY[key].en}
                    </span>
                    {entry?.plan && (
                      <span className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {entry.plan}
                      </span>
                    )}
                  </div>

                  {entry?.status === 'ok' && entry.windows.length > 0 ? (
                    <div className="space-y-1.5">
                      {entry.windows.map((win) => (
                        <div key={win.id} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                            <span className="text-muted-foreground">{displayWindowLabel(win.label, isZh)}</span>
                            <span className={
                              !win.resetSinceObserved && win.remainingPercent !== null && win.remainingPercent <= 0
                                ? 'font-medium text-destructive'
                                : 'text-foreground'
                            }>
                              {win.resetSinceObserved
                                ? (isZh ? '上次记录后已重置' : 'Reset since last observed')
                                : (isZh ? `剩余 ${win.remainingPercent}%` : `${win.remainingPercent}% left`)}
                              {!win.resetSinceObserved && win.resetsAt && (
                                <span className="text-muted-foreground">
                                  {' · '}
                                  {formatResetTime(win.resetsAt, isZh)}
                                </span>
                              )}
                            </span>
                          </div>
                          {!win.resetSinceObserved && win.remainingPercent !== null && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full transition-all ${progressBarClass(win.remainingPercent)}`}
                                style={{ width: `${Math.max(0, Math.min(100, win.remainingPercent))}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                      {entry.source === 'session-log' && entry.observedAt && (
                        <div className="text-[10px] text-muted-foreground">
                          {isZh
                            ? `来自最近一次 Codex 会话快照（${new Date(entry.observedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}）`
                            : `From latest Codex session log (${new Date(entry.observedAt).toLocaleTimeString()})`}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {summary.detailText || summary.compactText}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
