import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ExternalLink,
  MessageSquarePlus,
  Pin,
  RefreshCw,
} from 'lucide-react';
import { readPreferT3Chat, writePreferT3Chat } from './t3Events';
import type { T3Strings } from './i18n';
import T3QuotaPopover from './T3QuotaPopover';
import type { ProviderUsageEntry } from './useModelQuotas';
import {
  isSafeT3Link,
  isSettledStatus,
  normalizeT3Status,
  type T3ChatDetail,
  type T3ChatSummary,
  type T3ModelOption,
} from './types';

interface T3TopBarProps {
  chats: T3ChatSummary[];
  models: T3ModelOption[];
  activeChatId: string | null;
  activeChat: T3ChatDetail | null;
  showHiddenThreads?: boolean;
  hiddenThreadCount?: number;
  onToggleShowHidden?: () => void;
  selectedProvider?: string | null;
  selectedModel?: string | null;
  quotaProviders?: ProviderUsageEntry[] | null;
  quotaLoading?: boolean;
  quotaError?: string | null;
  quotaUpdatedAt?: number | null;
  onRefreshQuota?: () => void;
  isSubmitting: boolean;
  isRefreshing: boolean;
  strings: T3Strings;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onRefresh: () => void;
  onExit: () => void;
}

function getStatusDotClass(detail: T3ChatDetail | null): string | null {
  if (!detail) return null;
  const pending = detail.pendingRequestCount ?? 0;
  const status = normalizeT3Status(detail.status);
  if (pending > 0 || status === 'waiting') {
    return 'bg-amber-500 animate-pulse';
  }
  if (status === 'unknown') {
    return 'bg-amber-500';
  }
  if (status === 'archived') {
    return 'bg-muted-foreground/60';
  }
  if (!isSettledStatus(status)) {
    return 'bg-blue-500 animate-pulse';
  }
  if (status === 'failed') {
    return 'bg-destructive';
  }
  if (status === 'completed' || status === 'idle') {
    return 'bg-emerald-500';
  }
  return 'bg-muted-foreground/60';
}

export default function T3TopBar({
  chats,
  models,
  activeChatId,
  activeChat,
  showHiddenThreads = false,
  hiddenThreadCount = 0,
  onToggleShowHidden,
  selectedProvider,
  selectedModel,
  quotaProviders = null,
  quotaLoading = false,
  quotaError = null,
  quotaUpdatedAt = null,
  onRefreshQuota,
  isSubmitting,
  isRefreshing,
  strings,
  onSelectChat,
  onNewChat,
  onRefresh,
  onExit,
}: T3TopBarProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [preferDefault, setPreferDefault] = useState<boolean>(() => readPreferT3Chat());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const handleTogglePreferDefault = () => {
    const next = !preferDefault;
    setPreferDefault(next);
    writePreferT3Chat(next);
  };

  useEffect(() => {
    if (!historyOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!dropdownRef.current?.contains(event.target as Node)) {
        setHistoryOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHistoryOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [historyOpen]);

  const modelLabelMap = new Map(models.map((m) => [m.model, m.label || m.model]));
  const activeSummary = activeChatId ? chats.find((c) => c.id === activeChatId) || null : null;
  const currentTitle = activeChatId
    ? activeChat?.title?.trim() || activeSummary?.title?.trim() || strings.untitledChat
    : strings.newChat;

  const statusDot = activeChatId ? getStatusDotClass(activeChat) : null;
  const safeT3Url = activeChat?.link && isSafeT3Link(activeChat.link) ? activeChat.link.trim() : null;

  const iconBtnBase =
    'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-45';

  return (
    <header className="shrink-0 border-b border-border bg-background/95 backdrop-blur-sm px-2.5 sm:px-4 h-12 flex items-center justify-between gap-2">
      {/* Left: T3 badge + History dropdown */}
      <div className="min-w-0 flex-1 flex items-center gap-1.5">
        <span className="shrink-0 inline-flex items-center rounded-md border border-border bg-muted/70 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-foreground">
          {strings.brandBadge}
        </span>

        <div ref={dropdownRef} className="relative min-w-0 flex-1 max-w-[260px] sm:max-w-[340px]">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setHistoryOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={historyOpen}
            aria-controls={historyOpen ? listboxId : undefined}
            aria-label={strings.historyLabel}
            title={currentTitle}
            className="flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-card px-2.5 text-left text-xs sm:text-sm font-medium text-foreground transition-colors hover:bg-muted/80 disabled:pointer-events-none disabled:opacity-50"
          >
            {statusDot && (
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${statusDot}`}
                title={activeChat ? strings.statusLabel(activeChat.status) : undefined}
              />
            )}
            <span className="min-w-0 flex-1 truncate">{currentTitle}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
                historyOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {historyOpen && (
            <div
              id={listboxId}
              role="listbox"
              aria-label={strings.historyLabel}
              className="absolute left-0 top-full z-40 mt-1.5 w-[min(320px,calc(100vw-1.5rem))] max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
            >
              <button
                type="button"
                role="option"
                aria-selected={activeChatId === null}
                onClick={() => {
                  setHistoryOpen(false);
                  onNewChat();
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted ${
                  activeChatId === null ? 'bg-muted/80 text-foreground' : 'text-foreground'
                }`}
              >
                <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate">{strings.newChat}</span>
                {activeChatId === null && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>

              {chats.length > 0 && <div className="my-1 border-t border-border/70" />}

              {chats.length === 0 ? (
                <div className="px-2.5 py-4 text-center text-xs text-muted-foreground">
                  {strings.historyEmpty}
                </div>
              ) : (
                chats.map((chat) => {
                  const isSelected = chat.id === activeChatId;
                  const modelLabel = chat.model ? modelLabelMap.get(chat.model) || chat.model : '';
                  const relTime = strings.formatRelativeTime(chat.updatedAt);
                  return (
                    <button
                      key={chat.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setHistoryOpen(false);
                        onSelectChat(chat.id);
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted ${
                        isSelected ? 'bg-muted text-foreground' : 'text-foreground'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {chat.title?.trim() || strings.untitledChat}
                          </span>
                          {chat.source === 't3' && (
                            <span className="shrink-0 rounded border border-border/80 bg-muted/60 px-1 py-0 text-[10px] text-muted-foreground">
                              T3
                            </span>
                          )}
                          {chat.isSubagent && (
                            <span className="shrink-0 rounded border border-border/80 bg-muted/60 px-1 py-0 text-[10px] text-muted-foreground">
                              {strings.isZh ? '子代理' : 'Sub'}
                            </span>
                          )}
                          {chat.archived && (
                            <span className="shrink-0 rounded border border-border/80 bg-muted/60 px-1 py-0 text-[10px] text-muted-foreground">
                              {strings.isZh ? '已归档' : 'Archived'}
                            </span>
                          )}
                        </div>
                        {(modelLabel || relTime) && (
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            {modelLabel && <span className="truncate max-w-[160px]">{modelLabel}</span>}
                            {modelLabel && relTime && <span aria-hidden="true">·</span>}
                            {relTime && <span className="shrink-0">{relTime}</span>}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}

              {onToggleShowHidden && (hiddenThreadCount > 0 || showHiddenThreads) && (
                <>
                  <div className="my-1 border-t border-border/70" />
                  <button
                    type="button"
                    onClick={() => onToggleShowHidden()}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <span>
                      {showHiddenThreads
                        ? (strings.isZh ? '仅显示顶层用户对话' : 'Show top-level user chats only')
                        : (strings.isZh
                          ? `显示已归档与子代理线程 (${hiddenThreadCount})`
                          : `Show archived & subagent threads (${hiddenThreadCount})`)}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Quota / New / Refresh / Open in T3 / Back to Native */}
      <div className="shrink-0 flex items-center gap-1">
        {onRefreshQuota && (
          <T3QuotaPopover
            providers={quotaProviders}
            loading={quotaLoading}
            error={quotaError}
            updatedAt={quotaUpdatedAt}
            activeProvider={selectedProvider}
            activeModel={selectedModel}
            isZh={strings.isZh}
            onRefresh={onRefreshQuota}
          />
        )}

        <button
          type="button"
          disabled={isSubmitting}
          onClick={onNewChat}
          title={strings.newChat}
          aria-label={strings.newChat}
          className={iconBtnBase}
        >
          <MessageSquarePlus className="h-4 w-4 shrink-0" />
          <span className="hidden md:inline">{strings.newChatShort}</span>
        </button>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={onRefresh}
          title={isRefreshing ? strings.refreshing : strings.refresh}
          aria-label={isRefreshing ? strings.refreshing : strings.refresh}
          className={iconBtnBase}
        >
          <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>

        {safeT3Url ? (
          <a
            href={safeT3Url}
            target="_blank"
            rel="noopener noreferrer"
            title={strings.openInT3}
            aria-label={strings.openInT3}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-card px-2 sm:px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{strings.openInT3Short}</span>
          </a>
        ) : (
          <button
            type="button"
            disabled
            title={strings.openInT3Unavailable}
            aria-label={strings.openInT3Unavailable}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border/50 px-2 sm:px-2.5 text-xs font-medium text-muted-foreground opacity-45 cursor-not-allowed"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{strings.openInT3Short}</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleTogglePreferDefault}
          aria-pressed={preferDefault}
          title={preferDefault ? strings.defaultT3OnHint : strings.defaultT3OffHint}
          className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
            preferDefault
              ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15'
              : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <Pin className={`h-3.5 w-3.5 shrink-0 ${preferDefault ? 'fill-current' : ''}`} />
          <span className="hidden lg:inline">{preferDefault ? strings.defaultT3Active : strings.defaultT3Label}</span>
        </button>

        <button
          type="button"
          onClick={onExit}
          title={strings.backToNative}
          aria-label={strings.backToNative}
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-border/80 bg-background px-2 sm:px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">{strings.backToNativeShort}</span>
        </button>
      </div>
    </header>
  );
}
