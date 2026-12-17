import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  T3ApiError,
  createUuid,
  fetchT3Chat,
  fetchT3Overview,
  isAbortError,
  postT3Turn,
} from './api';
import { composeTurnText, extractTextAttachments } from './attachments';
import { useT3Strings } from './i18n';
import T3Composer from './T3Composer';
import T3MessageList from './T3MessageList';
import T3StatusBanner from './T3StatusBanner';
import T3TopBar from './T3TopBar';
import { useModelQuotas } from './useModelQuotas';
import {
  getPollIntervalMs,
  isChatTurnSettled,
  normalizeT3Status,
  pickLatestChat,
  shouldPollChat,
  type T3ChatDetail,
  type T3ChatProps,
  type T3ChatSummary,
  type T3ModelOption,
  type T3TextAttachment,
} from './types';

const MAX_CONSECUTIVE_POLL_ERRORS = 5;

function resolveModelAndEffort(
  models: T3ModelOption[],
  preferredModel?: string,
  preferredEffort?: string,
): { model: string; effort: string } {
  const trimmedModel = (preferredModel || '').trim();
  const trimmedEffort = (preferredEffort || '').trim();

  if (trimmedModel) {
    const def = models.find((item) => item.model === trimmedModel);
    if (def) {
      const validEffort =
        trimmedEffort && (def.efforts.length === 0 || def.efforts.includes(trimmedEffort))
          ? trimmedEffort
          : def.defaultEffort || def.efforts[0] || '';
      return { model: def.model, effort: validEffort };
    }
    return { model: trimmedModel, effort: trimmedEffort };
  }

  if (models.length > 0) {
    const first = models[0];
    return {
      model: first.model,
      effort: first.defaultEffort || first.efforts[0] || '',
    };
  }

  return { model: '', effort: '' };
}

export default function T3Chat({
  projectName,
  initialText,
  initialChatId,
  taskDraft,
  onExit,
  sendByCtrlEnter = false,
}: T3ChatProps) {
  const strings = useT3Strings();
  const quotas = useModelQuotas();
  const initialDraftText = typeof initialText === 'string' && initialText.trim() ? initialText : '';
  const initialTargetChatId =
    typeof initialChatId === 'string' && initialChatId.trim() ? initialChatId.trim() : null;

  // Overview state
  const [models, setModels] = useState<T3ModelOption[]>([]);
  const [chats, setChats] = useState<T3ChatSummary[]>([]);
  const [showHiddenThreads, setShowHiddenThreads] = useState<boolean>(false);
  const [hiddenThreadCount, setHiddenThreadCount] = useState<number>(0);
  const [available, setAvailable] = useState<boolean>(true);
  const [overviewLoaded, setOverviewLoaded] = useState<boolean>(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState<boolean>(true);

  // Active chat state (never cached in localStorage)
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChat, setActiveChat] = useState<T3ChatDetail | null>(null);
  const [isLoadingChat, setIsLoadingChat] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [pollPaused, setPollPaused] = useState<boolean>(false);

  // Errors
  const [actionError, setActionError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  // Composer state
  const [draft, setDraft] = useState<string>(initialDraftText);
  const [attachments, setAttachments] = useState<T3TextAttachment[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedEffort, setSelectedEffort] = useState<string>('');

  // Concurrency, ordering, and lifecycle refs
  const mountedRef = useRef<boolean>(true);
  const projectRef = useRef<string>(projectName);
  const activeChatIdRef = useRef<string | null>(null);
  const modelsRef = useRef<T3ModelOption[]>([]);
  const selectedModelRef = useRef<string>('');

  const overviewSeqRef = useRef<number>(0);
  const overviewAbortRef = useRef<AbortController | null>(null);
  const detailSeqRef = useRef<number>(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pollErrorCountRef = useRef<number>(0);

  const submittingRef = useRef<boolean>(false);
  const userSelectionDirtyRef = useRef<boolean>(false);
  const lastSyncedChatIdRef = useRef<string | null>(null);
  const lastSettledRef = useRef<boolean | null>(null);
  const preferNewChatRef = useRef<boolean>(Boolean(initialDraftText) && !initialTargetChatId);
  const pendingInitialChatIdRef = useRef<string | null>(initialTargetChatId);
  const lastAppliedInitialChatIdRef = useRef<string | null>(initialTargetChatId);
  const lastAppliedInitialTextRef = useRef<string>(initialDraftText);
  const lastAppliedTaskDraftRef = useRef<{ text: string } | undefined>(undefined);

  modelsRef.current = models;
  selectedModelRef.current = selectedModel;

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const abortDetailFetch = useCallback(() => {
    clearPollTimer();
    if (detailAbortRef.current) {
      detailAbortRef.current.abort();
      detailAbortRef.current = null;
    }
  }, [clearPollTimer]);

  const abortOverviewFetch = useCallback(() => {
    if (overviewAbortRef.current) {
      overviewAbortRef.current.abort();
      overviewAbortRef.current = null;
    }
  }, []);

  const loadOverviewRef = useRef<
    (options?: { selectInitial?: boolean; showLoading?: boolean }) => Promise<void>
  >(async () => {});

  const loadChatDetail = useCallback(
    async (chatId: string, options: { showLoading?: boolean; isPoll?: boolean } = {}) => {
      const { showLoading = false, isPoll = false } = options;
      const targetProject = projectRef.current;

      // Avoid overlapping polls
      if (isPoll && detailAbortRef.current) {
        return;
      }

      clearPollTimer();
      if (!isPoll && detailAbortRef.current) {
        detailAbortRef.current.abort();
        detailAbortRef.current = null;
      }

      const seq = ++detailSeqRef.current;
      const controller = new AbortController();
      detailAbortRef.current = controller;

      if (showLoading) {
        setIsLoadingChat(true);
      }

      try {
        const detail = await fetchT3Chat(targetProject, chatId, controller.signal);

        if (
          !mountedRef.current ||
          seq !== detailSeqRef.current ||
          projectRef.current !== targetProject ||
          activeChatIdRef.current !== chatId
        ) {
          return;
        }

        if (detailAbortRef.current === controller) {
          detailAbortRef.current = null;
        }

        pollErrorCountRef.current = 0;
        setPollPaused(false);
        setActiveChat(detail);
        if (showLoading) {
          setIsLoadingChat(false);
        }

        const settled = isChatTurnSettled(detail);
        const shouldSyncSelection =
          lastSyncedChatIdRef.current !== chatId || !settled || !userSelectionDirtyRef.current;

        if (shouldSyncSelection) {
          const resolved = resolveModelAndEffort(modelsRef.current, detail.model, detail.effort);
          setSelectedModel(resolved.model);
          setSelectedEffort(resolved.effort);
          lastSyncedChatIdRef.current = chatId;
        }

        // Refresh chat list quietly when a running turn finishes so titles & timestamps update
        if (lastSettledRef.current === false && settled) {
          void loadOverviewRef.current({ selectInitial: false, showLoading: false });
        }
        lastSettledRef.current = settled;

        if (shouldPollChat(detail)) {
          const delay = getPollIntervalMs(detail);
          pollTimerRef.current = window.setTimeout(() => {
            pollTimerRef.current = null;
            if (
              mountedRef.current &&
              projectRef.current === targetProject &&
              activeChatIdRef.current === chatId
            ) {
              void loadChatDetail(chatId, { isPoll: true });
            }
          }, delay);
        }
      } catch (error) {
        if (detailAbortRef.current === controller) {
          detailAbortRef.current = null;
        }
        if (isAbortError(error)) {
          return;
        }
        if (
          !mountedRef.current ||
          seq !== detailSeqRef.current ||
          projectRef.current !== targetProject ||
          activeChatIdRef.current !== chatId
        ) {
          return;
        }

        if (showLoading) {
          setIsLoadingChat(false);
        }

        if (isPoll) {
          pollErrorCountRef.current += 1;
          if (pollErrorCountRef.current >= MAX_CONSECUTIVE_POLL_ERRORS) {
            setPollPaused(true);
          } else {
            const backoffMs = Math.min(10000, 3000 * pollErrorCountRef.current);
            pollTimerRef.current = window.setTimeout(() => {
              pollTimerRef.current = null;
              if (
                mountedRef.current &&
                projectRef.current === targetProject &&
                activeChatIdRef.current === chatId
              ) {
                void loadChatDetail(chatId, { isPoll: true });
              }
            }, backoffMs);
          }
        } else {
          const message = error instanceof Error ? error.message : String(error);
          setActionError(message);
        }
      }
    },
    [clearPollTimer],
  );

  const showHiddenRef = useRef<boolean>(false);
  showHiddenRef.current = showHiddenThreads;

  const loadOverview = useCallback(
    async (options: { selectInitial?: boolean; showLoading?: boolean; includeHidden?: boolean } = {}) => {
      const { selectInitial = false, showLoading = false, includeHidden = showHiddenRef.current } = options;
      const targetProject = projectRef.current;

      abortOverviewFetch();
      const seq = ++overviewSeqRef.current;
      const controller = new AbortController();
      overviewAbortRef.current = controller;

      if (showLoading) {
        setIsLoadingOverview(true);
      }

      try {
        const data = await fetchT3Overview(targetProject, controller.signal, { includeHidden });

        if (
          !mountedRef.current ||
          seq !== overviewSeqRef.current ||
          projectRef.current !== targetProject
        ) {
          return;
        }

        if (overviewAbortRef.current === controller) {
          overviewAbortRef.current = null;
        }

        modelsRef.current = data.models;
        setModels(data.models);
        setChats(data.chats);
        setHiddenThreadCount((data.hiddenSubagentCount ?? 0) + (data.hiddenArchivedCount ?? 0));
        setAvailable(data.available);
        setOverviewError(data.error ?? null);
        setOverviewLoaded(true);
        setIsLoadingOverview(false);

        if (selectInitial && !preferNewChatRef.current && activeChatIdRef.current === null) {
          const requestedId = pendingInitialChatIdRef.current;
          pendingInitialChatIdRef.current = null;
          const requestedChat = requestedId ? data.chats.find((c) => c.id === requestedId) : null;
          const latest = requestedChat ?? (!requestedId ? pickLatestChat(data.chats) : null);
          const targetId = requestedId || latest?.id || null;

          if (targetId) {
            activeChatIdRef.current = targetId;
            setActiveChatId(targetId);
            setActiveChat(null);
            userSelectionDirtyRef.current = false;
            lastSyncedChatIdRef.current = null;
            lastSettledRef.current = null;

            if (latest) {
              const initialChoice = resolveModelAndEffort(data.models, latest.model, latest.effort);
              setSelectedModel(initialChoice.model);
              setSelectedEffort(initialChoice.effort);
            }

            void loadChatDetail(targetId, { showLoading: true });
            return;
          }
        }

        // Ensure a valid default model is picked when in new-chat mode
        if (!selectedModelRef.current && data.models.length > 0) {
          const fallback = resolveModelAndEffort(data.models);
          setSelectedModel(fallback.model);
          setSelectedEffort(fallback.effort);
        }
      } catch (error) {
        if (overviewAbortRef.current === controller) {
          overviewAbortRef.current = null;
        }
        if (isAbortError(error)) {
          return;
        }
        if (
          !mountedRef.current ||
          seq !== overviewSeqRef.current ||
          projectRef.current !== targetProject
        ) {
          return;
        }

        setAvailable(false);
        setOverviewLoaded(true);
        setIsLoadingOverview(false);
        setOverviewError(error instanceof Error ? error.message : String(error));
      }
    },
    [abortOverviewFetch, loadChatDetail],
  );

  loadOverviewRef.current = loadOverview;

  // Mount & projectName change lifecycle
  useEffect(() => {
    mountedRef.current = true;
    projectRef.current = projectName;

    abortOverviewFetch();
    abortDetailFetch();
    overviewSeqRef.current += 1;
    detailSeqRef.current += 1;
    pollErrorCountRef.current = 0;
    submittingRef.current = false;
    userSelectionDirtyRef.current = false;
    lastSyncedChatIdRef.current = null;
    lastSettledRef.current = null;

    const nextChatId = typeof initialChatId === 'string' && initialChatId.trim() ? initialChatId.trim() : null;
    const hasInitial = typeof initialText === 'string' && initialText.trim().length > 0;
    preferNewChatRef.current = hasInitial && !nextChatId;
    pendingInitialChatIdRef.current = nextChatId;
    lastAppliedInitialChatIdRef.current = nextChatId;
    lastAppliedInitialTextRef.current = hasInitial ? initialText : '';
    lastAppliedTaskDraftRef.current = undefined;

    activeChatIdRef.current = null;
    setActiveChatId(null);
    setActiveChat(null);
    setModels([]);
    setChats([]);
    setShowHiddenThreads(false);
    setHiddenThreadCount(0);
    setAvailable(true);
    setOverviewLoaded(false);
    setOverviewError(null);
    setActionError(null);
    setAttachmentError(null);
    setPollPaused(false);
    setIsSubmitting(false);
    setIsLoadingChat(false);
    setSelectedModel('');
    setSelectedEffort('');
    setAttachments([]);
    setDraft(hasInitial && !nextChatId ? initialText : '');

    void loadOverview({ selectInitial: !preferNewChatRef.current, showLoading: true });

    return () => {
      mountedRef.current = false;
      abortOverviewFetch();
      abortDetailFetch();
    };
    // initialText is intentionally handled on project mount and via dedicated effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectName, abortOverviewFetch, abortDetailFetch, loadOverview]);

  // Apply new non-empty initialText updates without auto-sending
  useEffect(() => {
    const nextText = typeof initialText === 'string' && initialText.trim() ? initialText : '';
    if (!nextText || nextText === lastAppliedInitialTextRef.current) {
      return;
    }
    lastAppliedInitialTextRef.current = nextText;
    if (submittingRef.current) {
      return;
    }

    abortDetailFetch();
    detailSeqRef.current += 1;
    pollErrorCountRef.current = 0;
    preferNewChatRef.current = true;
    userSelectionDirtyRef.current = false;
    lastSyncedChatIdRef.current = null;
    lastSettledRef.current = null;

    activeChatIdRef.current = null;
    setActiveChatId(null);
    setActiveChat(null);
    setIsLoadingChat(false);
    setPollPaused(false);
    setActionError(null);
    setAttachmentError(null);
    setAttachments([]);
    setDraft(nextText);

    if (modelsRef.current.length > 0 && !modelsRef.current.some((m) => m.model === selectedModelRef.current)) {
      const fallback = resolveModelAndEffort(modelsRef.current);
      setSelectedModel(fallback.model);
      setSelectedEffort(fallback.effort);
    }
  }, [initialText, abortDetailFetch]);

  // Apply taskDraft into the composer without auto-sending
  useEffect(() => {
    if (!taskDraft || taskDraft === lastAppliedTaskDraftRef.current) {
      return;
    }
    const nextText = typeof taskDraft.text === 'string' && taskDraft.text.trim() ? taskDraft.text : '';
    if (!nextText) {
      return;
    }
    lastAppliedTaskDraftRef.current = taskDraft;
    if (submittingRef.current) {
      return;
    }
    setDraft(nextText);
  }, [taskDraft]);

  const handleSelectChat = useCallback(
    (chatId: string) => {
      if (submittingRef.current) return;
      if (chatId === activeChatIdRef.current) {
        pollErrorCountRef.current = 0;
        setPollPaused(false);
        setActionError(null);
        void loadChatDetail(chatId, { showLoading: false });
        return;
      }

      abortDetailFetch();
      detailSeqRef.current += 1;
      pollErrorCountRef.current = 0;
      preferNewChatRef.current = false;
      userSelectionDirtyRef.current = false;
      lastSyncedChatIdRef.current = null;
      lastSettledRef.current = null;

      activeChatIdRef.current = chatId;
      setActiveChatId(chatId);
      setActiveChat(null);
      setPollPaused(false);
      setActionError(null);

      const summary = chats.find((c) => c.id === chatId);
      if (summary) {
        const previewChoice = resolveModelAndEffort(modelsRef.current, summary.model, summary.effort);
        setSelectedModel(previewChoice.model);
        setSelectedEffort(previewChoice.effort);
      }

      void loadChatDetail(chatId, { showLoading: true });
    },
    [abortDetailFetch, chats, loadChatDetail],
  );

  // Switch directly when initialChatId changes while mounted
  useEffect(() => {
    const nextChatId = typeof initialChatId === 'string' && initialChatId.trim() ? initialChatId.trim() : null;
    if (!nextChatId || nextChatId === lastAppliedInitialChatIdRef.current) {
      return;
    }
    lastAppliedInitialChatIdRef.current = nextChatId;
    pendingInitialChatIdRef.current = nextChatId;
    if (submittingRef.current) {
      return;
    }
    if (overviewLoaded) {
      pendingInitialChatIdRef.current = null;
      handleSelectChat(nextChatId);
    }
  }, [initialChatId, overviewLoaded, handleSelectChat]);

  const handleNewChat = useCallback(() => {
    if (submittingRef.current) return;

    abortDetailFetch();
    detailSeqRef.current += 1;
    pollErrorCountRef.current = 0;
    preferNewChatRef.current = true;
    userSelectionDirtyRef.current = false;
    lastSyncedChatIdRef.current = null;
    lastSettledRef.current = null;

    activeChatIdRef.current = null;
    setActiveChatId(null);
    setActiveChat(null);
    setIsLoadingChat(false);
    setPollPaused(false);
    setActionError(null);
    setAttachmentError(null);
    setDraft('');
    setAttachments([]);

    if (modelsRef.current.length > 0 && !modelsRef.current.some((m) => m.model === selectedModelRef.current)) {
      const fallback = resolveModelAndEffort(modelsRef.current);
      setSelectedModel(fallback.model);
      setSelectedEffort(fallback.effort);
    }
  }, [abortDetailFetch]);

  const handleRefresh = useCallback(async () => {
    if (submittingRef.current) return;

    pollErrorCountRef.current = 0;
    setPollPaused(false);
    setActionError(null);
    setIsRefreshing(true);

    const currentChatId = activeChatIdRef.current;
    const tasks: Array<Promise<unknown>> = [
      loadOverview({
        selectInitial: currentChatId === null && !preferNewChatRef.current,
        showLoading: false,
      }),
    ];

    if (currentChatId) {
      tasks.push(loadChatDetail(currentChatId, { showLoading: false }));
    }

    await Promise.allSettled(tasks);
    if (mountedRef.current) {
      setIsRefreshing(false);
    }
  }, [loadChatDetail, loadOverview]);

  const handleModelChange = useCallback((nextModel: string) => {
    userSelectionDirtyRef.current = true;
    setSelectedModel(nextModel);
    const def = modelsRef.current.find((item) => item.model === nextModel);
    if (def) {
      setSelectedEffort(def.defaultEffort || def.efforts[0] || '');
    } else {
      setSelectedEffort('');
    }
  }, []);

  const handleEffortChange = useCallback((nextEffort: string) => {
    userSelectionDirtyRef.current = true;
    setSelectedEffort(nextEffort);
  }, []);

  const handleAddFiles = useCallback(
    async (files: FileList | File[]) => {
      if (submittingRef.current) return;
      const { added, rejected } = await extractTextAttachments(files, attachments);
      if (!mountedRef.current) return;

      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
      }

      if (rejected.length > 0) {
        const messages = rejected.map((item) => {
          switch (item.reason) {
            case 'binary':
              return strings.attachmentErrorBinary(item.fileName);
            case 'tooLarge':
              return strings.attachmentErrorTooLarge(item.fileName);
            case 'totalLimit':
              return strings.attachmentErrorTotalLimit(item.fileName);
            default:
              return strings.attachmentErrorRead(item.fileName);
          }
        });
        setAttachmentError(messages.join(' '));
      } else {
        setAttachmentError(null);
      }
    },
    [attachments, strings],
  );

  const handleRemoveAttachment = useCallback((id: string) => {
    if (submittingRef.current) return;
    setAttachments((prev) => prev.filter((item) => item.id !== id));
    setAttachmentError(null);
  }, []);

  // Derive strict send & model-switch gating
  const hasActiveDetail = Boolean(activeChat && activeChatId && activeChat.id === activeChatId);
  const activeStatus = hasActiveDetail ? normalizeT3Status(activeChat?.status) : null;
  const pendingCount = hasActiveDetail ? activeChat?.pendingRequestCount ?? 0 : 0;
  const activeSettled = hasActiveDetail ? isChatTurnSettled(activeChat) : false;

  const canSwitchModel = useMemo(() => {
    if (!available || isSubmitting || models.length === 0) return false;
    if (activeChatId === null) {
      return !isLoadingOverview;
    }
    return hasActiveDetail && activeSettled;
  }, [available, isSubmitting, models.length, activeChatId, isLoadingOverview, hasActiveDetail, activeSettled]);

  const hasDraftPayload = draft.trim().length > 0 || attachments.length > 0;

  const canSend = useMemo(() => {
    if (!available || isSubmitting || !selectedModel || !hasDraftPayload) return false;
    if (activeChatId === null) {
      return !isLoadingOverview;
    }
    return hasActiveDetail && activeSettled;
  }, [
    available,
    isSubmitting,
    selectedModel,
    hasDraftPayload,
    activeChatId,
    isLoadingOverview,
    hasActiveDetail,
    activeSettled,
  ]);

  const switchLockReason = useMemo(() => {
    if (canSwitchModel) return undefined;
    if (isLoadingOverview || (activeChatId !== null && !hasActiveDetail)) {
      return strings.switchLockedLoading;
    }
    if (pendingCount > 0) {
      return strings.switchLockedApproval;
    }
    if (activeStatus === 'archived') {
      return strings.switchLockedArchived;
    }
    if (activeStatus === 'unknown') {
      return strings.switchLockedUnknown;
    }
    return strings.switchLockedRunning;
  }, [canSwitchModel, isLoadingOverview, activeChatId, hasActiveDetail, pendingCount, activeStatus, strings]);

  const placeholder = useMemo(() => {
    if (overviewLoaded && !available) return strings.placeholderUnavailable;
    if (isSubmitting) return strings.placeholderSubmitting;
    if (isLoadingOverview || (activeChatId !== null && !hasActiveDetail)) {
      return strings.placeholderLoading;
    }
    if (pendingCount > 0) return strings.placeholderApproval;
    if (activeStatus === 'archived') return strings.placeholderArchived;
    if (activeStatus === 'unknown') return strings.placeholderUnknown;
    if (activeStatus === 'waiting') return strings.placeholderWaiting;
    if (activeChatId !== null && !activeSettled) return strings.placeholderRunning;
    return strings.placeholderReady;
  }, [
    overviewLoaded,
    available,
    isSubmitting,
    isLoadingOverview,
    activeChatId,
    hasActiveDetail,
    pendingCount,
    activeStatus,
    activeSettled,
    strings,
  ]);

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current || !canSend) return;

    const text = composeTurnText(draft, attachments);
    if (!text) return;

    const targetProject = projectRef.current;
    const isExistingChat = activeChatIdRef.current !== null;
    const targetChatId = activeChatIdRef.current ?? createUuid();
    const requestId = createUuid();
    const previousRunId = isExistingChat ? (activeChat?.latestRunId ?? null) : null;
    const modelDef = modelsRef.current.find((item) => item.model === selectedModel);
    const modelToSend = selectedModel;
    const effortToSend = selectedEffort || modelDef?.defaultEffort || modelDef?.efforts[0] || '';

    submittingRef.current = true;
    setIsSubmitting(true);
    setActionError(null);
    setAttachmentError(null);
    abortDetailFetch();

    try {
      const response = await postT3Turn(targetProject, {
        id: targetChatId,
        requestId,
        text,
        model: modelToSend,
        effort: effortToSend,
        previousRunId,
      });

      if (!mountedRef.current || projectRef.current !== targetProject) {
        return;
      }

      const resolvedChatId = response.id || targetChatId;
      preferNewChatRef.current = false;
      userSelectionDirtyRef.current = false;
      lastSyncedChatIdRef.current = resolvedChatId;
      lastSettledRef.current = false;

      activeChatIdRef.current = resolvedChatId;
      setActiveChatId(resolvedChatId);
      setDraft('');
      setAttachments([]);

      // Mark previous settled snapshot as unknown until the post-send GET returns
      // so stale pre-send status can never briefly re-enable send or model switch.
      setActiveChat((prev) =>
        prev && prev.id === resolvedChatId
          ? { ...prev, status: 'unknown', model: modelToSend, effort: effortToSend }
          : null,
      );

      // Fetch authoritative state from server immediately after POST
      void loadOverview({ selectInitial: false, showLoading: false });
      await loadChatDetail(resolvedChatId, { showLoading: false });
    } catch (error) {
      if (!mountedRef.current || projectRef.current !== targetProject) {
        return;
      }
      // Never auto-resend on error; preserve draft and attachments so user can verify & decide
      if (error instanceof T3ApiError && error.isNetworkError) {
        setActionError(`${strings.networkErrorNoRetry} (${error.message})`);
      } else if (error instanceof Error && error.message) {
        setActionError(`${error.message}`);
      } else {
        setActionError(strings.sendFailedNoRetry);
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  }, [
    canSend,
    draft,
    attachments,
    activeChat?.latestRunId,
    selectedModel,
    selectedEffort,
    abortDetailFetch,
    loadChatDetail,
    loadOverview,
    strings,
  ]);

  const handleToggleShowHidden = useCallback(() => {
    const next = !showHiddenRef.current;
    showHiddenRef.current = next;
    setShowHiddenThreads(next);
    void loadOverview({ selectInitial: false, showLoading: false, includeHidden: next });
  }, [loadOverview]);

  const currentModelDef = useMemo(
    () => models.find((item) => item.model === selectedModel) || null,
    [models, selectedModel],
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden bg-background text-foreground">
      <T3TopBar
        chats={chats}
        models={models}
        activeChatId={activeChatId}
        activeChat={activeChat}
        showHiddenThreads={showHiddenThreads}
        hiddenThreadCount={hiddenThreadCount}
        onToggleShowHidden={handleToggleShowHidden}
        selectedProvider={currentModelDef?.provider}
        selectedModel={selectedModel}
        quotaProviders={quotas.providers}
        quotaLoading={quotas.loading}
        quotaError={quotas.error}
        quotaUpdatedAt={quotas.updatedAt}
        onRefreshQuota={() => {
          void quotas.refresh(true);
        }}
        isSubmitting={isSubmitting}
        isRefreshing={isRefreshing}
        strings={strings}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onRefresh={() => {
          void handleRefresh();
        }}
        onExit={onExit}
      />

      <T3StatusBanner
        available={available}
        overviewLoaded={overviewLoaded}
        overviewError={overviewError}
        activeChat={activeChat}
        isSubmitting={isSubmitting}
        isRefreshing={isRefreshing}
        pollPaused={pollPaused}
        actionError={actionError}
        attachmentError={attachmentError}
        strings={strings}
        onRefresh={() => {
          void handleRefresh();
        }}
        onExit={onExit}
        onDismissActionError={() => setActionError(null)}
        onDismissAttachmentError={() => setAttachmentError(null)}
      />

      <T3MessageList
        activeChatId={activeChatId}
        activeChat={activeChat}
        models={models}
        isLoadingOverview={isLoadingOverview}
        isLoadingChat={isLoadingChat}
        isSubmitting={isSubmitting}
        strings={strings}
        onSelectStarterPrompt={(prompt) => setDraft(prompt)}
      />

      <T3Composer
        projectName={projectName}
        draft={draft}
        onDraftChange={setDraft}
        attachments={attachments}
        onAddFiles={(files) => {
          void handleAddFiles(files);
        }}
        onRemoveAttachment={handleRemoveAttachment}
        models={models}
        selectedModel={selectedModel}
        selectedEffort={selectedEffort}
        quotaProviders={quotas.providers}
        onModelChange={handleModelChange}
        onEffortChange={handleEffortChange}
        canSend={canSend}
        canSwitchModel={canSwitchModel}
        switchLockReason={switchLockReason}
        isSubmitting={isSubmitting}
        placeholder={placeholder}
        sendByCtrlEnter={sendByCtrlEnter}
        strings={strings}
        onSubmit={() => {
          void handleSubmit();
        }}
      />
    </div>
  );
}
