import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { T3Markdown, copyTextToClipboard } from '../chat/t3/T3Markdown';
import T3QuotaPopover from '../chat/t3/T3QuotaPopover';
import { useModelQuotas } from '../chat/t3/useModelQuotas';
import { useT3Strings } from '../chat/t3/i18n';
import { isSafeT3Link, type T3ModelOption } from '../chat/t3/types';
import {
  ACTIVE_RUN_STATUSES,
  POLLABLE_RUN_STATUSES,
  T3ApiError,
  approveT3TaskRun,
  cancelT3TaskRun,
  fetchT3RunsOverview,
  isAbortError,
  pauseT3TaskRun,
  rejectT3TaskRun,
  resumeT3TaskRun,
  retryT3Subtask,
  startT3TaskRun,
  syncT3TaskRun,
  type StartT3SubtaskInput,
  type T3RunMode,
  type T3Subtask,
  type T3TaskRun,
} from './t3RunApi';

export interface OrchestratorTaskItem {
  id: string | number;
  title: string;
  description?: string;
  stage?: string;
  status: string;
  dependencies?: Array<string | number>;
  suggestedSkills?: string[];
  testStrategy?: string;
}

export interface T3TaskOrchestratorProps {
  projectName: string;
  tasks: OrchestratorTaskItem[];
  selectedTaskId?: string | null;
  onClearSelectedTask?: () => void;
  onTasksChanged?: () => void;
}

interface WorkerDraft {
  key: string;
  role: string;
  model: string;
  effort: string;
  prompt: string;
}

interface ReviewDraft {
  reviewNote: string;
  artifactsText: string;
}

const POLL_INTERVAL_MS = 3000;
const MAX_WORKERS = 4;
const MAX_CONSECUTIVE_POLL_FAILURES = 3;

function normalizeTaskStatus(status?: string | null): string {
  const raw = String(status || '').trim().toLowerCase();
  if (!raw || raw === 'todo' || raw === 'open') return 'pending';
  if (raw === 'completed' || raw === 'complete') return 'done';
  if (raw === 'in_progress' || raw === 'inprogress') return 'in-progress';
  return raw;
}

function resolveModelSelection(
  models: T3ModelOption[],
  preferredModel: string,
  preferredEffort?: string,
): { model: string; effort: string } {
  if (models.length === 0) {
    return { model: preferredModel, effort: preferredEffort || 'medium' };
  }
  const found = models.find((m) => m.model === preferredModel) || models[0];
  const effort =
    preferredEffort && found.efforts.includes(preferredEffort)
      ? preferredEffort
      : found.defaultEffort && found.efforts.includes(found.defaultEffort)
        ? found.defaultEffort
        : found.efforts[0] || 'medium';
  return { model: found.model, effort };
}

function getWorkerPresets(isZh: boolean): Array<{ role: string; prompt: string }> {
  if (isZh) {
    return [
      {
        role: '数据与计算核查',
        prompt:
          '只读核查本项目相关数据文件、脚本、参数配置与计算结果：核对数值口径、单位、样本量、复现逻辑及异常值，列出直接文件证据与未验证项。',
      },
      {
        role: '证据与结论一致性核查',
        prompt:
          '只读核查当前研究结论、图表/表格与任务验收标准之间的一致性：检查是否存在无证据支撑的推断、引用缺失或边界条件遗漏，给出逐项核查清单。',
      },
      {
        role: '方法与对照基准复核',
        prompt:
          '只读审查实验设计、对照组设置与评估指标是否符合研究范围和基准说明，指出潜在混杂因素或比较偏差。',
      },
      {
        role: '交付物与格式规范检查',
        prompt:
          '只读检查相关文稿、表格、图表和路径命名是否满足验收标准，列出待补齐或需修正的条目。',
      },
    ];
  }
  return [
    {
      role: 'Data & Calculation Audit',
      prompt:
        'In read-only mode, audit relevant datasets, scripts, parameters, and numeric outputs: verify formulas, units, sample sizes, and edge cases, citing exact file evidence and flagging anything unverified.',
    },
    {
      role: 'Evidence & Claim Consistency Audit',
      prompt:
        'In read-only mode, cross-check claims, tables/figures, and acceptance criteria against project artifacts: identify unsupported claims, missing citations, or scope mismatches.',
    },
    {
      role: 'Methodology & Baseline Review',
      prompt:
        'In read-only mode, review experimental setup, baselines, and metrics against the declared research scope and highlight potential confounders or gaps.',
    },
    {
      role: 'Deliverables & Format Check',
      prompt:
        'In read-only mode, inspect generated outputs, file paths, and structure against the acceptance strategy and list remaining items.',
    },
  ];
}

function createInitialWorkers(isZh: boolean, models: T3ModelOption[]): WorkerDraft[] {
  const presets = getWorkerPresets(isZh);
  const workerSel = resolveModelSelection(models, 'gemini-4-neon', 'medium');
  return [0, 1].map((idx) => ({
    key: `worker-preset-${idx + 1}-${Date.now()}`,
    role: presets[idx].role,
    model: workerSel.model,
    effort: workerSel.effort,
    prompt: presets[idx].prompt,
  }));
}

function getRunStatusMeta(status: string, isZh: boolean): { label: string; badgeClass: string; spinning?: boolean } {
  switch (status) {
    case 'running_subtasks':
      return {
        label: isZh ? '并行核查中' : 'Running Subtasks',
        badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
        spinning: true,
      };
    case 'running_lead':
      return {
        label: isZh ? '主代理汇总中' : 'Lead Running',
        badgeClass: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
        spinning: true,
      };
    case 'cancelling':
      return {
        label: isZh ? '取消中' : 'Cancelling',
        badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
        spinning: true,
      };
    case 'paused':
      return {
        label: isZh ? '已暂停' : 'Paused',
        badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      };
    case 'subtask_failed':
      return {
        label: isZh ? '子任务失败' : 'Subtask Failed',
        badgeClass: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    case 'pending_review':
      return {
        label: isZh ? '待验收' : 'Pending Review',
        badgeClass: 'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300',
      };
    case 'approved':
      return {
        label: isZh ? '已通过' : 'Approved',
        badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      };
    case 'rejected':
      return {
        label: isZh ? '已退回' : 'Rejected',
        badgeClass: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
      };
    case 'failed':
      return {
        label: isZh ? '执行失败' : 'Failed',
        badgeClass: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    case 'cancelled':
      return {
        label: isZh ? '已取消' : 'Cancelled',
        badgeClass: 'border-border bg-muted text-muted-foreground',
      };
    default:
      return {
        label: status || (isZh ? '未知状态' : 'Unknown'),
        badgeClass: 'border-border bg-muted text-muted-foreground',
      };
  }
}

function getSubtaskStatusMeta(status: string, isZh: boolean): { label: string; badgeClass: string; spinning?: boolean } {
  switch (status) {
    case 'running':
      return {
        label: isZh ? '运行中' : 'Running',
        badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
        spinning: true,
      };
    case 'completed':
      return {
        label: isZh ? '已完成' : 'Completed',
        badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      };
    case 'failed':
      return {
        label: isZh ? '失败' : 'Failed',
        badgeClass: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
      };
    default:
      return {
        label: isZh ? '等待中' : 'Pending',
        badgeClass: 'border-border bg-muted text-muted-foreground',
      };
  }
}

function parseArtifactList(input: string): string[] {
  return input
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function upsertRun(list: T3TaskRun[], incoming: T3TaskRun): T3TaskRun[] {
  if (!incoming.id) return list;
  const idx = list.findIndex((item) => item.id === incoming.id);
  if (idx === -1) return [incoming, ...list];
  const next = [...list];
  next[idx] = incoming;
  return next;
}

export default function T3TaskOrchestrator({
  projectName,
  tasks,
  selectedTaskId = null,
  onClearSelectedTask,
  onTasksChanged,
}: T3TaskOrchestratorProps) {
  const { i18n } = useTranslation();
  const isZh = (i18n?.language || '').toLowerCase().startsWith('zh');
  const t3Strings = useT3Strings();
  const quotas = useModelQuotas();

  // Overview state
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [refreshingOverview, setRefreshingOverview] = useState(false);
  const [available, setAvailable] = useState(true);
  const [autoResearchActive, setAutoResearchActive] = useState(false);
  const [models, setModels] = useState<T3ModelOption[]>([]);
  const [runs, setRuns] = useState<T3TaskRun[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [networkOffline, setNetworkOffline] = useState(false);
  const [pollPaused, setPollPaused] = useState(false);

  // Action error banner (for POST/control actions)
  const [actionError, setActionError] = useState<string | null>(null);

  // Launcher state
  const [launcherTaskId, setLauncherTaskId] = useState<string>(selectedTaskId ? String(selectedTaskId) : '');
  const [launcherOpen, setLauncherOpen] = useState<boolean>(Boolean(selectedTaskId));
  const [mode, setMode] = useState<T3RunMode>('multi');
  const [leadSelection, setLeadSelection] = useState<{ model: string; effort: string }>({
    model: 'claude-sonnet-5-5',
    effort: 'high',
  });
  const [scopeNote, setScopeNote] = useState<string>('');
  const [workers, setWorkers] = useState<WorkerDraft[]>(() => createInitialWorkers(isZh, []));
  const [workersTouched, setWorkersTouched] = useState(false);
  const [submittingStart, setSubmittingStart] = useState(false);
  const [launcherError, setLauncherError] = useState<string | null>(null);

  // Per-run UI state
  const [busyRuns, setBusyRuns] = useState<Record<string, string>>({});
  const [busySubtasks, setBusySubtasks] = useState<Record<string, boolean>>({});
  const [expandedSubtasks, setExpandedSubtasks] = useState<Record<string, boolean>>({});
  const [expandedLeadOutputs, setExpandedLeadOutputs] = useState<Record<string, boolean>>({});
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraft>>({});
  const [copiedRunId, setCopiedRunId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const runsRef = useRef<T3TaskRun[]>(runs);
  const onTasksChangedRef = useRef(onTasksChanged);
  const overviewControllerRef = useRef<AbortController | null>(null);
  const workerCounterRef = useRef(3);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      overviewControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    runsRef.current = runs;
  }, [runs]);

  useEffect(() => {
    onTasksChangedRef.current = onTasksChanged;
  }, [onTasksChanged]);

  // Keep preset worker text aligned with UI language until user edits them
  useEffect(() => {
    if (!workersTouched) {
      setWorkers(createInitialWorkers(isZh, models));
    }
  }, [isZh, models, workersTouched]);

  // Sync external selectedTaskId into launcher
  useEffect(() => {
    if (selectedTaskId !== null && selectedTaskId !== undefined && String(selectedTaskId).trim() !== '') {
      setLauncherTaskId(String(selectedTaskId));
      setLauncherOpen(true);
      setLauncherError(null);
    }
  }, [selectedTaskId]);

  // Helper to get model label
  const modelMap = useMemo(() => {
    const map = new Map<string, T3ModelOption>();
    for (const m of models) {
      map.set(m.model, m);
    }
    return map;
  }, [models]);

  const getModelLabel = useCallback(
    (modelId: string) => modelMap.get(modelId)?.label || modelId,
    [modelMap],
  );

  // Sync selected models when available models list arrives
  useEffect(() => {
    if (models.length === 0) return;
    setLeadSelection((prev) => {
      const resolved = resolveModelSelection(models, prev.model || 'claude-sonnet-5-5', prev.effort);
      if (resolved.model === prev.model && resolved.effort === prev.effort) return prev;
      return resolved;
    });
    setWorkers((prev) =>
      prev.map((w) => {
        const resolved = resolveModelSelection(models, w.model || 'gemini-4-neon', w.effort);
        if (resolved.model === w.model && resolved.effort === w.effort) return w;
        return { ...w, model: resolved.model, effort: resolved.effort };
      }),
    );
  }, [models]);

  const loadOverview = useCallback(
    async (options: { isInitial?: boolean } = {}) => {
      if (!projectName) return;
      overviewControllerRef.current?.abort();
      const controller = new AbortController();
      overviewControllerRef.current = controller;

      if (options.isInitial) {
        setLoadingOverview(true);
      } else {
        setRefreshingOverview(true);
      }

      try {
        const data = await fetchT3RunsOverview(projectName, controller.signal);
        if (!mountedRef.current || controller.signal.aborted) return;

        setAvailable(data.available);
        setAutoResearchActive(data.autoResearchActive);
        setModels(data.models);
        setRuns(data.runs);
        setServerError(data.error || null);
        setNetworkOffline(false);
        setPollPaused(false);
      } catch (error) {
        if (isAbortError(error) || !mountedRef.current) return;
        if (error instanceof T3ApiError && error.isNetworkError) {
          setNetworkOffline(true);
          setServerError(
            isZh
              ? '无法连接到本地 Dr. Claw / T3 服务（网络离线或服务未响应）。'
              : 'Unable to reach Dr. Claw / T3 service (offline or unreachable).',
          );
        } else {
          setAvailable(false);
          setServerError(
            error instanceof Error
              ? error.message
              : isZh
                ? '加载 T3 调度看板失败。'
                : 'Failed to load T3 orchestration board.',
          );
        }
      } finally {
        if (mountedRef.current && !controller.signal.aborted) {
          setLoadingOverview(false);
          setRefreshingOverview(false);
        }
      }
    },
    [projectName, isZh],
  );

  // Initial fetch & reset on projectName change
  useEffect(() => {
    setRuns([]);
    setModels([]);
    setServerError(null);
    setActionError(null);
    setLauncherError(null);
    setNetworkOffline(false);
    setPollPaused(false);
    setBusyRuns({});
    setBusySubtasks({});
    setExpandedSubtasks({});
    setExpandedLeadOutputs({});
    setReviewDrafts({});
    void loadOverview({ isInitial: true });
  }, [projectName, loadOverview]);

  // Polling active runs every 3s cleanly with AbortController & no overlapping ticks
  const pollableKey = useMemo(
    () =>
      runs
        .filter((r) => POLLABLE_RUN_STATUSES.has(r.status))
        .map((r) => r.id)
        .sort()
        .join(','),
    [runs],
  );

  useEffect(() => {
    if (!projectName || !pollableKey || pollPaused) return;

    let cancelled = false;
    let timerId: number | null = null;
    let activeController: AbortController | null = null;
    let consecutiveFailures = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void tick();
      }, POLL_INTERVAL_MS);
    };

    const tick = async () => {
      if (cancelled) return;
      const ids = pollableKey.split(',').filter(Boolean);
      if (ids.length === 0) return;

      const controller = new AbortController();
      activeController = controller;

      const results = await Promise.allSettled(
        ids.map((runId) => syncT3TaskRun(projectName, runId, controller.signal)),
      );

      if (cancelled || controller.signal.aborted) return;

      const prevById = new Map(runsRef.current.map((r) => [r.id, r]));
      const updatedRuns: T3TaskRun[] = [];
      let anySuccess = false;
      let anyNetworkFailure = false;
      let boardStatusMayHaveChanged = false;

      for (const result of results) {
        if (result.status === 'fulfilled') {
          anySuccess = true;
          const nextRun = result.value;
          updatedRuns.push(nextRun);
          const prevRun = prevById.get(nextRun.id);
          if (
            prevRun &&
            prevRun.status !== nextRun.status &&
            (nextRun.status === 'pending_review' ||
              nextRun.status === 'approved' ||
              nextRun.status === 'rejected')
          ) {
            boardStatusMayHaveChanged = true;
          }
        } else if (!isAbortError(result.reason)) {
          if (result.reason instanceof T3ApiError && result.reason.isNetworkError) {
            anyNetworkFailure = true;
          }
        }
      }

      if (updatedRuns.length > 0 && mountedRef.current) {
        setRuns((prev) => {
          let next = prev;
          for (const item of updatedRuns) {
            next = upsertRun(next, item);
          }
          return next;
        });
      }

      if (boardStatusMayHaveChanged) {
        onTasksChangedRef.current?.();
      }

      if (anySuccess) {
        consecutiveFailures = 0;
        if (mountedRef.current) {
          setNetworkOffline(false);
        }
      } else if (anyNetworkFailure) {
        consecutiveFailures += 1;
        if (consecutiveFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
          if (mountedRef.current) {
            setNetworkOffline(true);
            setPollPaused(true);
          }
          return;
        }
      }

      const stillPollable =
        updatedRuns.length > 0
          ? updatedRuns.some((r) => POLLABLE_RUN_STATUSES.has(r.status)) ||
            updatedRuns.length < ids.length
          : true;

      if (!cancelled && stillPollable) {
        scheduleNext();
      }
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      activeController?.abort();
    };
  }, [projectName, pollableKey, pollPaused]);

  // Task lookup helpers
  const taskById = useMemo(() => {
    const map = new Map<string, OrchestratorTaskItem>();
    for (const task of tasks) {
      map.set(String(task.id), task);
    }
    return map;
  }, [tasks]);

  const nonDoneTasks = useMemo(
    () => tasks.filter((t) => normalizeTaskStatus(t.status) !== 'done'),
    [tasks],
  );

  const selectedTask = useMemo(
    () => (launcherTaskId ? taskById.get(String(launcherTaskId)) || null : null),
    [launcherTaskId, taskById],
  );

  const selectedTaskIsDone = selectedTask ? normalizeTaskStatus(selectedTask.status) === 'done' : false;

  const unmetDependencies = useMemo(() => {
    if (!selectedTask || !Array.isArray(selectedTask.dependencies)) return [];
    return selectedTask.dependencies
      .map((depId) => {
        const key = String(depId);
        const depTask = taskById.get(key);
        const satisfied = Boolean(depTask && normalizeTaskStatus(depTask.status) === 'done');
        return satisfied ? null : { id: key, title: depTask?.title || '' };
      })
      .filter((item): item is { id: string; title: string } => item !== null);
  }, [selectedTask, taskById]);

  const activeRunForSelectedTask = useMemo(() => {
    if (!selectedTask) return null;
    return (
      runs.find(
        (r) => String(r.taskId) === String(selectedTask.id) && ACTIVE_RUN_STATUSES.has(r.status),
      ) || null
    );
  }, [runs, selectedTask]);

  const selectedLeadModelOption = useMemo(
    () => modelMap.get(leadSelection.model) || models[0] || null,
    [modelMap, leadSelection.model, models],
  );

  const canStartNewRun =
    Boolean(selectedTask) &&
    !selectedTaskIsDone &&
    unmetDependencies.length === 0 &&
    !activeRunForSelectedTask &&
    available &&
    !autoResearchActive &&
    !networkOffline &&
    !loadingOverview &&
    !submittingStart &&
    models.length > 0;

  // Launcher handlers
  const handleSelectDropdownTask = (value: string) => {
    setLauncherError(null);
    if (!value) {
      setLauncherTaskId('');
      setLauncherOpen(false);
      onClearSelectedTask?.();
      return;
    }
    setLauncherTaskId(value);
    setLauncherOpen(true);
  };

  const handleCloseLauncher = () => {
    setLauncherOpen(false);
    setLauncherTaskId('');
    setLauncherError(null);
    onClearSelectedTask?.();
  };

  const handleLeadModelChange = (nextModel: string) => {
    setLeadSelection((prev) => resolveModelSelection(models, nextModel, prev.effort));
  };

  const handleAddWorker = () => {
    if (workers.length >= MAX_WORKERS) return;
    setWorkersTouched(true);
    const presets = getWorkerPresets(isZh);
    const preset = presets[workers.length % presets.length];
    const workerSel = resolveModelSelection(models, 'gemini-4-neon', 'medium');
    const nextIdx = workerCounterRef.current++;
    setWorkers((prev) => [
      ...prev,
      {
        key: `worker-${nextIdx}-${Date.now()}`,
        role: preset?.role || (isZh ? `核查代理 ${prev.length + 1}` : `Audit Worker ${prev.length + 1}`),
        model: workerSel.model,
        effort: workerSel.effort,
        prompt: preset?.prompt || '',
      },
    ]);
  };

  const handleRemoveWorker = (key: string) => {
    if (workers.length <= 1) return;
    setWorkersTouched(true);
    setWorkers((prev) => prev.filter((w) => w.key !== key));
  };

  const handleUpdateWorker = (key: string, patch: Partial<WorkerDraft>) => {
    setWorkersTouched(true);
    setWorkers((prev) =>
      prev.map((w) => {
        if (w.key !== key) return w;
        const next = { ...w, ...patch };
        if (patch.model !== undefined) {
          const resolved = resolveModelSelection(models, patch.model, next.effort);
          next.model = resolved.model;
          next.effort = resolved.effort;
        }
        return next;
      }),
    );
  };

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !canStartNewRun) return;
    setLauncherError(null);
    setActionError(null);

    let subtasksPayload: StartT3SubtaskInput[] | undefined;
    if (mode === 'multi') {
      if (workers.length < 1 || workers.length > MAX_WORKERS) {
        setLauncherError(
          isZh ? '多代理模式需配置 1 到 4 个并行只读子代理。' : 'Multi-agent mode requires 1 to 4 parallel workers.',
        );
        return;
      }
      const cleaned: StartT3SubtaskInput[] = [];
      for (let i = 0; i < workers.length; i += 1) {
        const w = workers[i];
        const role = w.role.trim();
        const prompt = w.prompt.trim();
        if (!role || !prompt) {
          setLauncherError(
            isZh
              ? `第 ${i + 1} 个子代理缺少角色名称或核查指令。`
              : `Worker #${i + 1} requires both a role name and instructions.`,
          );
          return;
        }
        cleaned.push({
          role,
          model: w.model,
          effort: w.effort,
          prompt,
        });
      }
      subtasksPayload = cleaned;
    }

    setSubmittingStart(true);
    try {
      const created = await startT3TaskRun(projectName, {
        taskId: String(selectedTask.id),
        mode,
        leadModel: leadSelection.model,
        leadEffort: leadSelection.effort,
        scopeNote: scopeNote.trim() || undefined,
        ...(mode === 'multi' ? { subtasks: subtasksPayload } : {}),
      });
      if (!mountedRef.current) return;
      setRuns((prev) => upsertRun(prev, created));
      setPollPaused(false);
      setNetworkOffline(false);
      setScopeNote('');
      setLauncherOpen(false);
      setLauncherTaskId('');
      onClearSelectedTask?.();
      onTasksChanged?.();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof T3ApiError && error.isNetworkError) {
        setNetworkOffline(true);
        setLauncherError(
          isZh
            ? '网络异常，无法确认调度请求是否已提交（不会自动重发）。请先点击“刷新”核实看板状态后再决定是否重试。'
            : 'Network error — request delivery is uncertain (will not auto-resubmit). Refresh first to check whether the run started.',
        );
      } else {
        setLauncherError(
          error instanceof Error
            ? error.message
            : isZh
              ? '启动 T3 调度失败（未自动重发）。'
              : 'Failed to start T3 run (not auto-retried).',
        );
      }
    } finally {
      if (mountedRef.current) {
        setSubmittingStart(false);
      }
    }
  };

  // Run control helper
  const runCardAction = async (
    runId: string,
    actionName: string,
    fn: () => Promise<T3TaskRun>,
    options: { notifyTasksChanged?: boolean; detectReviewTransition?: boolean } = {},
  ) => {
    setActionError(null);
    setBusyRuns((prev) => ({ ...prev, [runId]: actionName }));
    const prevStatus = runsRef.current.find((r) => r.id === runId)?.status;
    try {
      const updated = await fn();
      if (!mountedRef.current) return;
      setRuns((prev) => upsertRun(prev, updated));
      setNetworkOffline(false);
      if (actionName === 'sync' || actionName === 'resume') {
        setPollPaused(false);
      }
      if (
        options.notifyTasksChanged ||
        (options.detectReviewTransition && prevStatus !== updated.status && updated.status === 'pending_review')
      ) {
        onTasksChanged?.();
      }
    } catch (error) {
      if (!mountedRef.current || isAbortError(error)) return;
      if (error instanceof T3ApiError && error.isNetworkError) {
        setNetworkOffline(true);
        setActionError(
          isZh
            ? '网络异常，操作结果未知（不会自动重发）。请点击刷新确认当前状态。'
            : 'Network error — action outcome is uncertain (will not auto-resubmit). Refresh to verify state.',
        );
      } else {
        setActionError(
          error instanceof Error
            ? error.message
            : isZh
              ? '操作失败，请刷新状态后重试。'
              : 'Action failed. Refresh and try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setBusyRuns((prev) => {
          const next = { ...prev };
          delete next[runId];
          return next;
        });
      }
    }
  };

  const handleRetrySubtask = async (runId: string, subtaskId: string) => {
    setActionError(null);
    setBusySubtasks((prev) => ({ ...prev, [subtaskId]: true }));
    try {
      const updated = await retryT3Subtask(projectName, runId, subtaskId);
      if (!mountedRef.current) return;
      setRuns((prev) => upsertRun(prev, updated));
      setPollPaused(false);
      setNetworkOffline(false);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof T3ApiError && error.isNetworkError) {
        setNetworkOffline(true);
        setActionError(
          isZh
            ? '重试子任务时网络异常（不会自动重发）。请刷新核实子任务状态。'
            : 'Network error while retrying subtask (not auto-retried). Refresh to check subtask state.',
        );
      } else {
        setActionError(
          error instanceof Error
            ? error.message
            : isZh
              ? '重试子任务失败。'
              : 'Failed to retry subtask.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setBusySubtasks((prev) => {
          const next = { ...prev };
          delete next[subtaskId];
          return next;
        });
      }
    }
  };

  const getReviewDraft = (runId: string): ReviewDraft =>
    reviewDrafts[runId] || { reviewNote: '', artifactsText: '' };

  const updateReviewDraft = (runId: string, patch: Partial<ReviewDraft>) => {
    setReviewDrafts((prev) => ({
      ...prev,
      [runId]: { ...(prev[runId] || { reviewNote: '', artifactsText: '' }), ...patch },
    }));
  };

  const handleReviewDecision = async (runId: string, decision: 'approve' | 'reject') => {
    const draft = getReviewDraft(runId);
    const payload = {
      reviewNote: draft.reviewNote.trim(),
      artifacts: parseArtifactList(draft.artifactsText),
    };
    await runCardAction(
      runId,
      decision,
      () =>
        decision === 'approve'
          ? approveT3TaskRun(projectName, runId, payload)
          : rejectT3TaskRun(projectName, runId, payload),
      { notifyTasksChanged: true },
    );
  };

  const handleCopyLeadOutput = (runId: string, text: string) => {
    void copyTextToClipboard(text).then((ok) => {
      if (!ok || !mountedRef.current) return;
      setCopiedRunId(runId);
      window.setTimeout(() => {
        if (mountedRef.current) {
          setCopiedRunId((curr) => (curr === runId ? null : curr));
        }
      }, 1500);
    });
  };

  const activeRunCount = useMemo(
    () => runs.filter((r) => ACTIVE_RUN_STATUSES.has(r.status)).length,
    [runs],
  );
  const pendingReviewCount = useMemo(
    () => runs.filter((r) => r.status === 'pending_review').length,
    [runs],
  );

  return (
    <section
      className="rounded-xl border border-border bg-card text-card-foreground shadow-sm"
      aria-label={isZh ? 'T3 多代理研究调度看板' : 'T3 Multi-Agent Research Orchestrator'}
    >
      {/* Top Header */}
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              <Users className="h-3.5 w-3.5" />
              {isZh ? 'T3 多代理调度' : 'T3 Orchestrator'}
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {isZh ? '研究看板协作编排' : 'Research Board Multi-Agent Runs'}
            </h2>
            {activeRunCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                <Loader2 className="h-3 w-3 animate-spin" />
                {isZh ? `${activeRunCount} 个运行中` : `${activeRunCount} active`}
              </span>
            )}
            {pendingReviewCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2 py-0.5 text-xs font-medium text-purple-700 dark:text-purple-300">
                <Sparkles className="h-3 w-3" />
                {isZh ? `${pendingReviewCount} 个待验收` : `${pendingReviewCount} pending review`}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {isZh
              ? '按依赖顺序通过本机 T3 Code 分派只读并行核查与主代理汇总审核，最终由作者人工验收并更新任务状态。'
              : 'Dispatch read-only parallel workers and lead synthesis via local T3 Code with strict dependency order and human review.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <T3QuotaPopover
            providers={quotas.providers}
            loading={quotas.loading}
            error={quotas.error}
            updatedAt={quotas.updatedAt}
            isZh={isZh}
            onRefresh={() => {
              void quotas.refresh(true);
            }}
          />
          {/* Quick task picker */}
          <select
            value={launcherOpen ? launcherTaskId : ''}
            onChange={(e) => handleSelectDropdownTask(e.target.value)}
            disabled={nonDoneTasks.length === 0 && !selectedTask}
            aria-label={isZh ? '选择未完成任务发起 T3 调度' : 'Select a non-done task to orchestrate'}
            className="h-9 max-w-[260px] rounded-lg border border-border bg-background px-2.5 text-xs text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
          >
            <option value="">
              {nonDoneTasks.length === 0
                ? isZh
                  ? '暂无未完成看板任务'
                  : 'No open board tasks'
                : isZh
                  ? '+ 选择任务发起 T3 调度…'
                  : '+ Pick task to launch T3 run…'}
            </option>
            {nonDoneTasks.map((task) => (
              <option key={String(task.id)} value={String(task.id)}>
                #{task.id} · {task.title}
              </option>
            ))}
            {selectedTask && selectedTaskIsDone && (
              <option value={String(selectedTask.id)}>
                #{selectedTask.id} · {selectedTask.title} ({isZh ? '已完成' : 'Done'})
              </option>
            )}
          </select>

          <button
            type="button"
            onClick={() => void loadOverview({ isInitial: false })}
            disabled={loadingOverview || refreshingOverview}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingOverview ? 'animate-spin' : ''}`} />
            <span>{isZh ? '刷新' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Status & Error Banners */}
      <div className="space-y-3 p-4">
        {autoResearchActive && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold">
                {isZh ? '原版自动研究（Auto Research）正在运行' : 'Legacy Auto Research is Currently Active'}
              </div>
              <p className="mt-0.5 leading-relaxed opacity-90">
                {isZh
                  ? '为避免同一项目的任务看板被并发修改，已暂时禁用启动新的 T3 调度任务；待原版自动研究结束后刷新即可恢复。'
                  : 'Starting new T3 runs is disabled while legacy Auto Research is active on this project to prevent conflicting board writes.'}
              </p>
            </div>
          </div>
        )}

        {networkOffline && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {isZh ? '网络连接异常 / 服务离线' : 'Network Offline / Service Unreachable'}
                </div>
                <p className="mt-0.5 leading-relaxed opacity-90">
                  {pollPaused
                    ? isZh
                      ? '连续轮询失败，已暂停自动刷新（不会自动重发写操作）。请确认服务恢复后手动点击重试。'
                      : 'Auto-polling paused after repeated network failures (no POST requests will be auto-resubmitted). Retry manually once back online.'
                    : serverError ||
                      (isZh
                        ? '无法获取 T3 调度状态，请检查网络或本机服务后点击重试。'
                        : 'Could not reach the T3 orchestration endpoint. Check your connection and retry.')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadOverview({ isInitial: false })}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-red-500/40 bg-background/80 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-background dark:text-red-200 sm:self-center"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isZh ? '重试连接' : 'Retry'}
            </button>
          </div>
        )}

        {!networkOffline && !loadingOverview && !available && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {isZh ? 'T3 Code 当前不可用' : 'T3 Code Unavailable'}
                </div>
                <p className="mt-0.5 leading-relaxed opacity-90">
                  {serverError ||
                    (isZh
                      ? '未检测到可用的本机 T3 Code 命令，已禁用启动新任务。请启动 T3 Code 并确保 t3 在 PATH 中。'
                      : 'Local T3 Code CLI is unavailable. Start T3 Code and ensure the t3 binary is in PATH, then refresh.')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadOverview({ isInitial: false })}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-amber-500/40 bg-background/80 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-background dark:text-amber-200 sm:self-center"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isZh ? '重新检测' : 'Re-check'}
            </button>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-200"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="leading-relaxed">{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label={isZh ? '关闭提示' : 'Dismiss'}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Launcher Panel */}
        {launcherOpen && selectedTask && (
          <form
            onSubmit={handleStartRun}
            className="rounded-xl border border-indigo-500/30 bg-muted/25 p-4 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    #{selectedTask.id}
                  </span>
                  <h3 className="text-sm font-semibold text-foreground break-words">
                    {selectedTask.title}
                  </h3>
                  {selectedTask.stage && (
                    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
                      {selectedTask.stage}
                    </span>
                  )}
                </div>
                {selectedTask.description && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {selectedTask.description}
                  </p>
                )}
                {Array.isArray(selectedTask.suggestedSkills) && selectedTask.suggestedSkills.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-muted-foreground">
                      {isZh ? '建议技能：' : 'Suggested skills:'}
                    </span>
                    {selectedTask.suggestedSkills.map((skill) => (
                      <span
                        key={skill}
                        className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground/80"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleCloseLauncher}
                aria-label={isZh ? '关闭调度面板' : 'Close launcher'}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Acceptance criteria */}
            {selectedTask.testStrategy && (
              <div className="rounded-lg border border-border bg-background/80 p-3 text-xs">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                  {isZh ? '验收标准（Acceptance Criteria）' : 'Acceptance Criteria'}
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
                  {selectedTask.testStrategy}
                </p>
              </div>
            )}

            {/* Dependency & task eligibility notices */}
            {selectedTaskIsDone && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {isZh
                    ? `任务 #${selectedTask.id} 已标记完成，无需重复发起调度。`
                    : `Task #${selectedTask.id} is already done and cannot be dispatched again.`}
                </span>
              </div>
            )}

            {unmetDependencies.length > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-800 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">
                    {isZh ? '前置依赖任务尚未完成，暂不可启动' : 'Blocked by Unmet Dependencies'}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {unmetDependencies.map((dep) => (
                      <span
                        key={dep.id}
                        className="inline-flex items-center rounded border border-red-500/30 bg-background/80 px-2 py-0.5 font-mono text-[11px]"
                      >
                        #{dep.id}
                        {dep.title ? ` · ${dep.title}` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              Array.isArray(selectedTask.dependencies) &&
              selectedTask.dependencies.length > 0 && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isZh
                      ? `前置依赖已全部完成（#${selectedTask.dependencies.join(', #')}）`
                      : `All dependencies satisfied (#${selectedTask.dependencies.join(', #')})`}
                  </span>
                </div>
              )
            )}

            {activeRunForSelectedTask && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {isZh
                    ? `任务 #${selectedTask.id} 已有进行中的 T3 调度记录，请在下方卡片查看、重试或取消。`
                    : `Task #${selectedTask.id} already has an active T3 run below. Manage or cancel it before starting a new one.`}
                </span>
              </div>
            )}

            {/* Mode selector */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                {isZh ? '调度模式' : 'Orchestration Mode'}
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setMode('single')}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                    mode === 'single'
                      ? 'border-indigo-500 bg-indigo-500/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  <Bot className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground">
                      {isZh ? '单代理执行' : 'Single-Agent Execution'}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {isZh
                        ? '由主代理直接按验收标准推进并输出结构化报告进入待验收。'
                        : 'Lead agent executes directly against acceptance criteria and submits for review.'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('multi')}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                    mode === 'multi'
                      ? 'border-indigo-500 bg-indigo-500/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground">
                      {isZh ? '多代理并行核查 + 主代理汇总审核' : 'Multi-Agent Parallel Check + Lead Review'}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {isZh
                        ? '1–4 个只读子代理并行独立核查，全部完成后由主代理复算汇总。'
                        : '1–4 read-only parallel workers audit independently, then the lead synthesizes and checks conflicts.'}
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Lead model + effort */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-foreground">
                  {isZh ? '主代理模型（Lead Model）' : 'Lead Model'}
                </label>
                <select
                  value={leadSelection.model}
                  onChange={(e) => handleLeadModelChange(e.target.value)}
                  disabled={models.length === 0}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                >
                  {models.length === 0 ? (
                    <option value="">{isZh ? '暂无可用模型' : 'No models available'}</option>
                  ) : (
                    models.map((m) => (
                      <option key={m.model} value={m.model}>
                        {m.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-foreground">
                  {isZh ? '主代理推理强度（Effort）' : 'Lead Effort'}
                </label>
                <select
                  value={leadSelection.effort}
                  onChange={(e) =>
                    setLeadSelection((prev) => ({ ...prev, effort: e.target.value }))
                  }
                  disabled={!selectedLeadModelOption}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                >
                  {(selectedLeadModelOption?.efforts || ['medium']).map((eff) => (
                    <option key={eff} value={eff}>
                      {t3Strings.effortValueLabel(eff)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Scope Note */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-foreground">
                {isZh ? '研究范围与比较基准说明（可选）' : 'Research Scope & Baseline Note (optional)'}
              </label>
              <textarea
                value={scopeNote}
                onChange={(e) => setScopeNote(e.target.value)}
                rows={2}
                maxLength={4000}
                placeholder={
                  isZh
                    ? '例如：聚焦第 3 节主实验结果，以 Table 2 baseline 为基准，禁止修改原始数据目录…'
                    : 'e.g., Focus on Section 3 main experiments against Table 2 baseline; do not alter raw data...'
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            {/* Multi-agent parallel workers editor */}
            {mode === 'multi' && (
              <div className="space-y-2.5 rounded-lg border border-border bg-background/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      {isZh
                        ? `并行只读子代理（${workers.length} / ${MAX_WORKERS}）`
                        : `Parallel Read-Only Workers (${workers.length} / ${MAX_WORKERS})`}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {isZh
                        ? '子代理均在只读模式下并行核查，避免并发写文件冲突；可分别指定不同模型进行交叉验证。'
                        : 'Workers run concurrently in read-only mode to avoid file conflicts; assign distinct models for cross-checking.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddWorker}
                    disabled={workers.length >= MAX_WORKERS}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isZh ? '添加子代理' : 'Add Worker'}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {workers.map((worker, index) => {
                    const workerModelOpt = modelMap.get(worker.model) || models[0] || null;
                    return (
                      <div
                        key={worker.key}
                        className="rounded-lg border border-border bg-card p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {isZh ? `只读子代理 #${index + 1}` : `Read-Only Worker #${index + 1}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveWorker(worker.key)}
                            disabled={workers.length <= 1}
                            aria-label={isZh ? '移除子代理' : 'Remove worker'}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-red-500/10 hover:text-red-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>{isZh ? '移除' : 'Remove'}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={worker.role}
                            onChange={(e) => handleUpdateWorker(worker.key, { role: e.target.value })}
                            maxLength={80}
                            placeholder={isZh ? '角色名称（如：数据与计算核查）' : 'Worker role'}
                            className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          <select
                            value={worker.model}
                            onChange={(e) => handleUpdateWorker(worker.key, { model: e.target.value })}
                            disabled={models.length === 0}
                            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                          >
                            {models.map((m) => (
                              <option key={m.model} value={m.model}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={worker.effort}
                            onChange={(e) => handleUpdateWorker(worker.key, { effort: e.target.value })}
                            disabled={!workerModelOpt}
                            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                          >
                            {(workerModelOpt?.efforts || ['medium']).map((eff) => (
                              <option key={eff} value={eff}>
                                {t3Strings.effortValueLabel(eff)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <textarea
                          value={worker.prompt}
                          onChange={(e) => handleUpdateWorker(worker.key, { prompt: e.target.value })}
                          rows={2}
                          maxLength={8000}
                          placeholder={
                            isZh
                              ? '填写该只读子代理的具体核查任务与回报要求…'
                              : 'Specify read-only audit instructions and expected evidence...'
                          }
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {launcherError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-800 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-relaxed">{launcherError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleCloseLauncher}
                className="inline-flex h-9 items-center rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={!canStartNewRun}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingStart ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>
                  {submittingStart
                    ? isZh
                      ? '正在派发…'
                      : 'Dispatching…'
                    : mode === 'multi'
                      ? isZh
                        ? '启动多代理并行调度'
                        : 'Start Multi-Agent Run'
                      : isZh
                        ? '启动单代理执行'
                        : 'Start Single-Agent Run'}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Runs Board */}
        {loadingOverview ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{isZh ? '正在加载 T3 调度记录…' : 'Loading T3 orchestration runs…'}</span>
          </div>
        ) : runs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
            <Users className="mx-auto h-7 w-7 text-muted-foreground/60" />
            <div className="mt-2 text-sm font-medium text-foreground">
              {isZh ? '当前项目暂无 T3 调度记录' : 'No T3 Orchestrated Runs Yet'}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {isZh
                ? '从右上角下拉框选择任意未完成任务，或在研究看板中点击任务发起 T3 单/多代理调度。'
                : 'Select any open task above or from the research board to launch a single- or multi-agent T3 run.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {runs.map((run) => {
              const statusMeta = getRunStatusMeta(run.status, isZh);
              const isActive = ACTIVE_RUN_STATUSES.has(run.status);
              const isCancelling = run.status === 'cancelling';
              const isPendingReview = run.status === 'pending_review';
              const canPause =
                !run.paused &&
                (run.status === 'running_subtasks' ||
                  run.status === 'subtask_failed' ||
                  run.status === 'running_lead');
              const canResume = run.paused || run.status === 'paused';
              const canCancel = isActive && !isCancelling;
              const canRetrySubtaskOnRun =
                run.mode === 'multi' && !run.leadThreadId && isActive && !isCancelling;
              const busyAction = busyRuns[run.id];
              const isRunBusy = Boolean(busyAction);
              const leadLinkSafe = isSafeT3Link(run.leadLink) ? run.leadLink : null;
              const reviewDraft = getReviewDraft(run.id);
              const completedSubCount = run.subtasks.filter((s) => s.status === 'completed').length;
              const leadExpanded = Boolean(expandedLeadOutputs[run.id]);

              return (
                <article
                  key={run.id}
                  className={`rounded-xl border bg-background p-4 transition-colors ${
                    isPendingReview
                      ? 'border-purple-500/40 ring-1 ring-purple-500/15'
                      : 'border-border'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                          #{run.taskId}
                        </span>
                        <h3 className="text-sm font-semibold text-foreground break-words">
                          {run.taskTitle || (isZh ? `任务 #${run.taskId}` : `Task #${run.taskId}`)}
                        </h3>
                        {run.stage && (
                          <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground">
                            {run.stage}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                          {run.mode === 'multi' ? (
                            <>
                              <Layers className="h-3 w-3" />
                              {isZh ? '多代理并行' : 'Multi-Agent'}
                            </>
                          ) : (
                            <>
                              <Bot className="h-3 w-3" />
                              {isZh ? '单代理' : 'Single-Agent'}
                            </>
                          )}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.spinning && <Loader2 className="h-3 w-3 animate-spin" />}
                          {statusMeta.label}
                        </span>
                        {run.paused && run.status !== 'paused' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            <Pause className="h-3 w-3" />
                            {isZh ? '暂停自动推进' : 'Paused'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          {isZh ? '主代理：' : 'Lead: '}
                          <span className="font-medium text-foreground">
                            {getModelLabel(run.leadModel)}
                          </span>
                          {run.leadEffort ? ` (${t3Strings.effortValueLabel(run.leadEffort)})` : ''}
                        </span>

                        {leadLinkSafe && (
                          <a
                            href={leadLinkSafe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            <span>{isZh ? '在 T3 中查看主代理' : 'Open lead in T3'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}

                        {(run.updatedAt || run.createdAt) && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {t3Strings.formatRelativeTime(run.updatedAt || run.createdAt)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Control Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isRunBusy}
                        onClick={() =>
                          void runCardAction(
                            run.id,
                            'sync',
                            () => syncT3TaskRun(projectName, run.id),
                            { detectReviewTransition: true },
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busyAction === 'sync' ? 'animate-spin' : ''}`}
                        />
                        <span>{isZh ? '刷新同步' : 'Sync'}</span>
                      </button>

                      {canPause && (
                        <button
                          type="button"
                          disabled={isRunBusy}
                          onClick={() =>
                            void runCardAction(run.id, 'pause', () => pauseT3TaskRun(projectName, run.id))
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                          {busyAction === 'pause' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Pause className="h-3.5 w-3.5" />
                          )}
                          <span>{isZh ? '暂停' : 'Pause'}</span>
                        </button>
                      )}

                      {canResume && (
                        <button
                          type="button"
                          disabled={isRunBusy}
                          onClick={() =>
                            void runCardAction(
                              run.id,
                              'resume',
                              () => resumeT3TaskRun(projectName, run.id),
                              { detectReviewTransition: true },
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 disabled:opacity-50"
                        >
                          {busyAction === 'resume' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          <span>{isZh ? '继续' : 'Resume'}</span>
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={isRunBusy}
                          onClick={() =>
                            void runCardAction(run.id, 'cancel', () => cancelT3TaskRun(projectName, run.id))
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 text-xs font-medium text-red-700 hover:bg-red-500/20 dark:text-red-300 disabled:opacity-50"
                        >
                          {busyAction === 'cancel' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          <span>{isZh ? '取消' : 'Cancel'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Cancelling notice */}
                  {isCancelling && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span>
                        {isZh
                          ? '正在等待执行端结束...（远端 T3 线程确认停止后将自动更新为已取消）'
                          : 'Waiting for remote T3 execution to finish... (will settle to Cancelled once confirmed)'}
                      </span>
                    </div>
                  )}

                  {/* Run Error Banner */}
                  {run.error && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="break-words leading-relaxed">{run.error}</span>
                    </div>
                  )}

                  {/* Scope Note */}
                  {run.scopeNote && (
                    <div className="mt-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {isZh ? '研究范围：' : 'Scope: '}
                      </span>
                      <span className="whitespace-pre-wrap">{run.scopeNote}</span>
                    </div>
                  )}

                  {/* Multi-Agent Subtasks List */}
                  {run.mode === 'multi' && run.subtasks.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-foreground">
                          {isZh ? '并行只读子任务' : 'Parallel Read-Only Subtasks'}
                        </span>
                        <span className="text-muted-foreground">
                          {isZh
                            ? `${completedSubCount} / ${run.subtasks.length} 已完成`
                            : `${completedSubCount} / ${run.subtasks.length} completed`}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {run.subtasks.map((sub: T3Subtask) => {
                          const subMeta = getSubtaskStatusMeta(sub.status, isZh);
                          const subLinkSafe = isSafeT3Link(sub.link) ? sub.link : null;
                          const isExpanded = Boolean(expandedSubtasks[sub.id]);
                          const isSubRetrying = Boolean(busySubtasks[sub.id]);
                          const canRetryThis = sub.status === 'failed' && canRetrySubtaskOnRun;

                          return (
                            <div
                              key={sub.id}
                              className="rounded-lg border border-border/80 bg-card/60 p-3"
                            >
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground">
                                    {sub.role}
                                  </span>
                                  <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                    {getModelLabel(sub.model)}
                                    {sub.effort ? ` · ${t3Strings.effortValueLabel(sub.effort)}` : ''}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${subMeta.badgeClass}`}
                                  >
                                    {subMeta.spinning && <Loader2 className="h-3 w-3 animate-spin" />}
                                    {subMeta.label}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">
                                    {isZh ? `尝试 ${sub.attempts} 次` : `Attempts: ${sub.attempts}`}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {subLinkSafe && (
                                    <a
                                      href={subLinkSafe}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
                                    >
                                      <span>{isZh ? 'T3 线程' : 'T3 Thread'}</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}

                                  {sub.outputText && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedSubtasks((prev) => ({
                                          ...prev,
                                          [sub.id]: !prev[sub.id],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                                    >
                                      {isExpanded ? (
                                        <ChevronUp className="h-3 w-3" />
                                      ) : (
                                        <ChevronDown className="h-3 w-3" />
                                      )}
                                      <span>{isExpanded ? (isZh ? '收起回报' : 'Hide Output') : (isZh ? '查看回报' : 'Preview Output')}</span>
                                    </button>
                                  )}

                                  {canRetryThis && (
                                    <button
                                      type="button"
                                      disabled={isSubRetrying || isRunBusy}
                                      onClick={() => void handleRetrySubtask(run.id, sub.id)}
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-200 disabled:opacity-50"
                                    >
                                      {isSubRetrying ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <RotateCcw className="h-3 w-3" />
                                      )}
                                      <span>{isZh ? '重试子任务' : 'Retry Subtask'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {sub.error && (
                                <div className="mt-2 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-700 dark:text-red-300 break-words">
                                  {sub.error}
                                </div>
                              )}

                              {isExpanded && sub.outputText && (
                                <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border bg-background p-3">
                                  <T3Markdown
                                    content={sub.outputText}
                                    strings={t3Strings}
                                    className="text-xs sm:text-xs"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Pending Review Panel (Prominent Lead Synthesis + Approve / Reject) */}
                  {isPendingReview && (
                    <div className="mt-4 rounded-xl border border-purple-500/40 bg-purple-500/5 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                          <h4 className="text-sm font-semibold text-foreground">
                            {isZh ? '主代理汇总输出（请人工验收）' : 'Lead Synthesis Output (Review Required)'}
                          </h4>
                        </div>
                        {run.leadOutput && (
                          <button
                            type="button"
                            onClick={() => handleCopyLeadOutput(run.id, run.leadOutput)}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            {copiedRunId === run.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                <span>{isZh ? '已复制' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>{isZh ? '复制报告' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <div className="max-h-96 overflow-y-auto rounded-lg border border-border bg-background p-3.5">
                        {run.leadOutput ? (
                          <T3Markdown content={run.leadOutput} strings={t3Strings} className="text-xs sm:text-sm" />
                        ) : (
                          <p className="text-xs italic text-muted-foreground">
                            {isZh ? '（主代理暂无文本输出）' : '(No text output from lead agent)'}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-foreground">
                            {isZh ? '验收备注 / 退回意见（可选）' : 'Review Note / Feedback (optional)'}
                          </label>
                          <textarea
                            value={reviewDraft.reviewNote}
                            onChange={(e) => updateReviewDraft(run.id, { reviewNote: e.target.value })}
                            rows={2}
                            maxLength={2000}
                            placeholder={
                              isZh
                                ? '记录验收结论，或写明退回修改的具体要求…'
                                : 'Record acceptance notes or specific revision requests...'
                            }
                            className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-foreground">
                            {isZh ? '产出文件路径（逗号分隔，可选）' : 'Artifact Paths (comma-separated, optional)'}
                          </label>
                          <input
                            type="text"
                            value={reviewDraft.artifactsText}
                            onChange={(e) => updateReviewDraft(run.id, { artifactsText: e.target.value })}
                            placeholder={
                              isZh
                                ? '例如：results/table2.csv, reports/audit.md'
                                : 'e.g., results/table2.csv, reports/audit.md'
                            }
                            className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isRunBusy}
                          onClick={() => void handleReviewDecision(run.id, 'reject')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3.5 text-xs font-semibold text-orange-800 hover:bg-orange-500/20 dark:text-orange-200 disabled:opacity-50"
                        >
                          {busyAction === 'reject' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          <span>{isZh ? '退回修改' : 'Reject & Request Changes'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRunBusy}
                          onClick={() => void handleReviewDecision(run.id, 'approve')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {busyAction === 'approve' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>{isZh ? '通过验收（标为完成）' : 'Approve & Mark Done'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Settled / Non-review Lead Output & Review Metadata */}
                  {!isPendingReview && (run.leadOutput || run.reviewNote || run.artifacts.length > 0) && (
                    <div className="mt-3 space-y-2 border-t border-border/70 pt-3">
                      {run.reviewNote && (
                        <div className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {isZh ? '验收备注：' : 'Review Note: '}
                          </span>
                          <span className="whitespace-pre-wrap">{run.reviewNote}</span>
                        </div>
                      )}

                      {run.artifacts.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-medium text-foreground">
                            {isZh ? '登记产出：' : 'Artifacts: '}
                          </span>
                          {run.artifacts.map((artifact) => (
                            <span
                              key={artifact}
                              className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-foreground/85"
                            >
                              {artifact}
                            </span>
                          ))}
                        </div>
                      )}

                      {run.leadOutput && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLeadOutputs((prev) => ({
                                ...prev,
                                [run.id]: !prev[run.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            {leadExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {leadExpanded
                                ? isZh
                                  ? '收起主代理报告'
                                  : 'Hide Lead Report'
                                : isZh
                                  ? '查看主代理报告'
                                  : 'View Lead Report'}
                            </span>
                          </button>

                          {leadExpanded && (
                            <div className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-border bg-card p-3">
                              <T3Markdown
                                content={run.leadOutput}
                                strings={t3Strings}
                                className="text-xs sm:text-sm"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
