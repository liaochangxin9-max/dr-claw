import {
  AlertTriangle,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import type { T3Strings } from './i18n';
import {
  isSafeT3Link,
  isSettledStatus,
  normalizeT3Status,
  type T3ChatDetail,
} from './types';

interface T3StatusBannerProps {
  available: boolean;
  overviewLoaded: boolean;
  overviewError: string | null;
  activeChat: T3ChatDetail | null;
  isSubmitting: boolean;
  isRefreshing: boolean;
  pollPaused: boolean;
  actionError: string | null;
  attachmentError: string | null;
  strings: T3Strings;
  onRefresh: () => void;
  onExit: () => void;
  onDismissActionError: () => void;
  onDismissAttachmentError: () => void;
}

export default function T3StatusBanner({
  available,
  overviewLoaded,
  overviewError,
  activeChat,
  isSubmitting,
  isRefreshing,
  pollPaused,
  actionError,
  attachmentError,
  strings,
  onRefresh,
  onExit,
  onDismissActionError,
  onDismissAttachmentError,
}: T3StatusBannerProps) {
  const status = activeChat ? normalizeT3Status(activeChat.status) : null;
  const pendingCount = activeChat?.pendingRequestCount ?? 0;
  const safeT3Url = activeChat?.link && isSafeT3Link(activeChat.link) ? activeChat.link.trim() : null;

  const showUnavailable = overviewLoaded && !available;
  const showApproval = !showUnavailable && pendingCount > 0;
  const showArchived = !showUnavailable && !showApproval && status === 'archived';
  const showUnknown = !showUnavailable && !showApproval && !showArchived && status === 'unknown';
  const showWaiting = !showUnavailable && !showApproval && !showArchived && status === 'waiting';
  const showRunning =
    !showUnavailable &&
    !showApproval &&
    !showArchived &&
    !showUnknown &&
    !showWaiting &&
    Boolean(activeChat) &&
    !isSettledStatus(status);

  const showDetailError = Boolean(activeChat?.error);
  const showSettledNotice =
    !showUnavailable &&
    !showApproval &&
    (status === 'failed' ||
      status === 'interrupted' ||
      status === 'cancelled' ||
      status === 'rolled_back');

  const hasAnyBanner =
    showUnavailable ||
    showApproval ||
    showArchived ||
    showUnknown ||
    showWaiting ||
    showRunning ||
    isSubmitting ||
    showDetailError ||
    showSettledNotice ||
    pollPaused ||
    Boolean(actionError) ||
    Boolean(attachmentError);

  if (!hasAnyBanner) return null;

  return (
    <div className="shrink-0 px-3 sm:px-4 pt-2 space-y-1.5 max-w-4xl w-full mx-auto">
      {/* T3 unavailable */}
      {showUnavailable && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="min-w-0">
              <div className="font-medium text-destructive">{strings.unavailableTitle}</div>
              <div className="mt-0.5 text-muted-foreground break-words">
                {overviewError || strings.unavailableFallback}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{strings.refresh}</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-7 items-center rounded-lg bg-foreground px-2.5 text-xs font-medium text-background hover:opacity-90"
            >
              {strings.backToNativeShort}
            </button>
          </div>
        </div>
      )}

      {/* Pending approval in T3 */}
      {showApproval && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <div className="font-medium text-amber-800 dark:text-amber-300">
                {strings.approvalTitle(pendingCount)}
              </div>
              <div className="mt-0.5 text-muted-foreground">{strings.approvalDescription}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {safeT3Url && (
              <a
                href={safeT3Url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-600 px-2.5 text-xs font-medium text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
              >
                <ExternalLink className="h-3 w-3" />
                <span>{strings.openInT3}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
              title={strings.refresh}
            >
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      )}

      {/* Archived thread */}
      {showArchived && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 leading-relaxed">{strings.archivedBanner}</span>
          </div>
          {safeT3Url && (
            <a
              href={safeT3Url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted shrink-0"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{strings.openInT3Short}</span>
            </a>
          )}
        </div>
      )}

      {/* Unknown status */}
      {showUnknown && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="min-w-0 leading-relaxed text-amber-900 dark:text-amber-200">
              {strings.unknownBanner}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{strings.refresh}</span>
            </button>
            {safeT3Url && (
              <a
                href={safeT3Url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                <ExternalLink className="h-3 w-3" />
                <span>{strings.openInT3Short}</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Waiting for user input in T3 */}
      {showWaiting && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="min-w-0">{strings.waitingBanner}</span>
          </div>
          {safeT3Url && (
            <a
              href={safeT3Url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted shrink-0"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{strings.openInT3Short}</span>
            </a>
          )}
        </div>
      )}

      {/* Active turn running / submitting */}
      {(isSubmitting || showRunning) && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
            <span className="truncate">
              {isSubmitting ? strings.submittingBanner : strings.runningBanner}
            </span>
          </div>
          {status && !isSubmitting && (
            <span className="shrink-0 rounded-full bg-background/80 px-2 py-0.5 text-[11px] font-medium text-foreground border border-border/60">
              {strings.statusLabel(status)}
            </span>
          )}
        </div>
      )}

      {/* Settled abnormal statuses (failed / interrupted / cancelled / rolled_back) */}
      {showSettledNotice && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
            status === 'failed'
              ? 'border-destructive/30 bg-destructive/10 text-destructive'
              : 'border-border bg-muted/50 text-muted-foreground'
          }`}
        >
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {status === 'failed'
              ? strings.failedBanner
              : status === 'interrupted'
                ? strings.interruptedBanner
                : status === 'cancelled'
                  ? strings.cancelledBanner
                  : strings.rolledBackBanner}
          </span>
        </div>
      )}

      {/* Server-provided detail error */}
      {showDetailError && activeChat?.error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{activeChat.error}</span>
        </div>
      )}

      {/* Poll paused after consecutive failures */}
      {pollPaused && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <span className="min-w-0 flex-1">{strings.pollPausedNotice}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted shrink-0"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{strings.refresh}</span>
          </button>
        </div>
      )}

      {/* Action / API error */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissActionError}
            aria-label={strings.dismiss}
            className="shrink-0 rounded p-0.5 hover:bg-destructive/15"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Attachment rejection error */}
      {attachmentError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{attachmentError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissAttachmentError}
            aria-label={strings.dismiss}
            className="shrink-0 rounded p-0.5 hover:bg-amber-500/15"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
