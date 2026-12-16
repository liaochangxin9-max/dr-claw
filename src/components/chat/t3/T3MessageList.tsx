import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, Copy, Layers, Loader2, Paperclip, Sparkles, User } from 'lucide-react';
import SessionProviderLogo from '../../SessionProviderLogo';
import type { T3Strings } from './i18n';
import { T3Markdown, copyTextToClipboard } from './T3Markdown';
import {
  isSettledStatus,
  normalizeProviderLogoKey,
  normalizeT3Status,
  type T3ChatDetail,
  type T3Message,
  type T3ModelOption,
} from './types';

interface T3MessageListProps {
  activeChatId: string | null;
  activeChat: T3ChatDetail | null;
  models: T3ModelOption[];
  isLoadingOverview: boolean;
  isLoadingChat: boolean;
  isSubmitting: boolean;
  strings: T3Strings;
  onSelectStarterPrompt?: (prompt: string) => void;
}

function resolveModelDisplay(
  modelId: string | undefined,
  modelMap: Map<string, T3ModelOption>,
): { label: string; providerKey: string | null } | null {
  if (!modelId || !modelId.trim()) return null;
  const trimmed = modelId.trim();
  const def = modelMap.get(trimmed);
  return {
    label: def?.label || trimmed,
    providerKey: normalizeProviderLogoKey(def?.provider, trimmed),
  };
}

function MessageRow({
  message,
  modelMap,
  strings,
}: {
  message: T3Message;
  modelMap: Map<string, T3ModelOption>;
  strings: T3Strings;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const modelInfo = resolveModelDisplay(message.model, modelMap);

  const handleCopy = () => {
    void copyTextToClipboard(message.text || '').then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  if (isUser) {
    return (
      <div className="group flex flex-col items-end w-full">
        <div className="mb-1 flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
          {modelInfo && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
              title={`${strings.requestedModel}: ${message.model}`}
            >
              {modelInfo.providerKey && (
                <SessionProviderLogo provider={modelInfo.providerKey} className="h-3 w-3 shrink-0" />
              )}
              <span className="max-w-[160px] truncate">{modelInfo.label}</span>
            </span>
          )}
          <span className="font-medium text-foreground/80">{strings.you}</span>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-muted text-foreground">
            <User className="h-3 w-3" />
          </span>
        </div>

        <div className="max-w-[92%] sm:max-w-[82%] rounded-2xl rounded-tr-sm border border-border/70 bg-muted/80 px-3.5 py-2.5 text-sm sm:text-[15px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
          {message.text}
        </div>

        <div className="mt-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={copied ? strings.copied : strings.copy}
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? strings.copied : strings.copy}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-start w-full">
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-foreground shrink-0">
          {modelInfo?.providerKey ? (
            <SessionProviderLogo provider={modelInfo.providerKey} className="h-3.5 w-3.5" />
          ) : (
            <Bot className="h-3 w-3 text-muted-foreground" />
          )}
        </span>
        <span className="font-medium text-foreground">{strings.assistant}</span>
        {modelInfo && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
            title={`${strings.requestedModel}: ${message.model}`}
          >
            <span className="max-w-[200px] truncate">{modelInfo.label}</span>
          </span>
        )}
      </div>

      <div className="w-full min-w-0 pl-0 sm:pl-6">
        <div className="rounded-2xl border border-border/60 bg-card/80 px-3.5 py-3 sm:px-4">
          <T3Markdown content={message.text || ''} strings={strings} />
        </div>

        <div className="mt-1 flex items-center gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={copied ? strings.copied : strings.copy}
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? strings.copied : strings.copy}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function T3MessageList({
  activeChatId,
  activeChat,
  models,
  isLoadingOverview,
  isLoadingChat,
  isSubmitting,
  strings,
  onSelectStarterPrompt,
}: T3MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickyBottomRef = useRef(true);
  const lastChatIdRef = useRef<string | null>(activeChatId);

  const modelMap = useMemo(() => {
    const map = new Map<string, T3ModelOption>();
    for (const item of models) {
      map.set(item.model, item);
    }
    return map;
  }, [models]);

  const messages = activeChat?.messages ?? [];
  const status = activeChat ? normalizeT3Status(activeChat.status) : null;
  const isTurnActive =
    isSubmitting ||
    Boolean(
      activeChat &&
        status !== 'archived' &&
        ((activeChat.pendingRequestCount ?? 0) > 0 || !isSettledStatus(activeChat.status)),
    );

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickyBottomRef.current = distanceFromBottom < 80;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const switchedChat = lastChatIdRef.current !== activeChatId;
    lastChatIdRef.current = activeChatId;

    if (switchedChat) {
      stickyBottomRef.current = true;
    }

    if (stickyBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeChatId, messages.length, isTurnActive]);

  if (isLoadingOverview && !activeChat && !activeChatId) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{strings.loadingOverview}</span>
        </div>
      </div>
    );
  }

  if (activeChatId && isLoadingChat && !activeChat) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{strings.loadingChat}</span>
        </div>
      </div>
    );
  }

  if (messages.length === 0 && !isTurnActive) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-xl text-center space-y-4">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-card shadow-sm">
            <Sparkles className="h-5 w-5 text-foreground" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
              {strings.emptyTitle}
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground">
              {strings.emptySubtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1">
              <Layers className="h-3 w-3" />
              {strings.emptyHintSwitch}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1">
              <Paperclip className="h-3 w-3" />
              {strings.emptyHintAttach}
            </span>
          </div>
          {onSelectStarterPrompt && strings.starterPrompts.length > 0 && (
            <div className="pt-3 space-y-2">
              <p className="text-[11px] text-muted-foreground">{strings.starterHeading}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {strings.starterPrompts.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectStarterPrompt(item.prompt)}
                    className="inline-flex items-center rounded-full border border-border/80 bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4"
    >
      <div className="mx-auto w-full max-w-4xl space-y-5">
        {messages.map((msg, index) => (
          <MessageRow
            key={`${msg.runId || 'turn'}-${msg.role}-${index}`}
            message={msg}
            modelMap={modelMap}
            strings={strings}
          />
        ))}

        {isTurnActive && (
          <div className="flex items-center gap-2 pl-0 sm:pl-6 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
              <span>
                {isSubmitting
                  ? strings.sending
                  : status
                    ? strings.statusLabel(status)
                    : strings.runningBanner}
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
