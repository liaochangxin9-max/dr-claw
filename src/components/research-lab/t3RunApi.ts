import { authenticatedFetch } from '../../utils/api';
import { getT3ApiPrefix, isAbortError, T3ApiError } from '../chat/t3/api';
import type { T3ModelOption } from '../chat/t3/types';

export { isAbortError, T3ApiError };

export type T3RunMode = 'single' | 'multi';

export type T3RunStatus =
  | 'running_subtasks'
  | 'subtask_failed'
  | 'paused'
  | 'running_lead'
  | 'cancelling'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'failed'
  | 'cancelled';

export type T3SubtaskStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface T3Subtask {
  id: string;
  role: string;
  model: string;
  effort: string;
  prompt: string;
  threadId: string | null;
  runId: string | null;
  link: string | null;
  status: T3SubtaskStatus | string;
  outputText: string;
  error: string | null;
  attempts: number;
  updatedAt: string;
}

export interface T3TaskRun {
  id: string;
  taskId: string;
  taskTitle: string;
  stage: string;
  mode: T3RunMode;
  status: T3RunStatus | string;
  paused: boolean;
  leadModel: string;
  leadEffort: string;
  leadThreadId: string | null;
  leadRunId: string | null;
  leadLink: string | null;
  leadOutput: string;
  scopeNote: string;
  reviewNote: string;
  artifacts: string[];
  error: string | null;
  subtasks: T3Subtask[];
  createdAt: string;
  updatedAt: string;
}

export interface T3RunsOverviewResponse {
  available: boolean;
  remoteAccessMode?: string;
  autoResearchActive: boolean;
  models: T3ModelOption[];
  runs: T3TaskRun[];
  error?: string;
}

export interface StartT3SubtaskInput {
  role: string;
  model: string;
  effort: string;
  prompt: string;
}

export interface StartT3RunRequest {
  taskId: string;
  mode: T3RunMode;
  leadModel: string;
  leadEffort: string;
  scopeNote?: string;
  subtasks?: StartT3SubtaskInput[];
}

export interface ReviewT3RunRequest {
  reviewNote?: string;
  artifacts?: string[];
}

export const POLLABLE_RUN_STATUSES: ReadonlySet<string> = new Set([
  'running_subtasks',
  'running_lead',
  'cancelling',
]);

export const ACTIVE_RUN_STATUSES: ReadonlySet<string> = new Set([
  'running_subtasks',
  'subtask_failed',
  'paused',
  'running_lead',
  'cancelling',
]);

async function readJsonSafely<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function extractErrorMessage(payload: unknown, response: Response): string {
  if (payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string') {
    const msg = (payload as { error: string }).error.trim();
    if (msg) return msg;
  }
  return `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
}

function normalizeSubtask(raw: Partial<T3Subtask> | null | undefined): T3Subtask {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    role: typeof raw?.role === 'string' ? raw.role : '',
    model: typeof raw?.model === 'string' ? raw.model : '',
    effort: typeof raw?.effort === 'string' ? raw.effort : '',
    prompt: typeof raw?.prompt === 'string' ? raw.prompt : '',
    threadId: typeof raw?.threadId === 'string' && raw.threadId ? raw.threadId : null,
    runId: typeof raw?.runId === 'string' && raw.runId ? raw.runId : null,
    link: typeof raw?.link === 'string' && raw.link ? raw.link : null,
    status: typeof raw?.status === 'string' && raw.status ? raw.status : 'pending',
    outputText: typeof raw?.outputText === 'string' ? raw.outputText : '',
    error: typeof raw?.error === 'string' && raw.error ? raw.error : null,
    attempts: typeof raw?.attempts === 'number' && Number.isFinite(raw.attempts) ? raw.attempts : 0,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

function normalizeRun(raw: Partial<T3TaskRun> | null | undefined): T3TaskRun {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    taskId: typeof raw?.taskId === 'string' ? raw.taskId : String(raw?.taskId ?? ''),
    taskTitle: typeof raw?.taskTitle === 'string' ? raw.taskTitle : '',
    stage: typeof raw?.stage === 'string' ? raw.stage : '',
    mode: raw?.mode === 'multi' ? 'multi' : 'single',
    status: typeof raw?.status === 'string' && raw.status ? raw.status : 'failed',
    paused: Boolean(raw?.paused),
    leadModel: typeof raw?.leadModel === 'string' ? raw.leadModel : '',
    leadEffort: typeof raw?.leadEffort === 'string' ? raw.leadEffort : '',
    leadThreadId: typeof raw?.leadThreadId === 'string' && raw.leadThreadId ? raw.leadThreadId : null,
    leadRunId: typeof raw?.leadRunId === 'string' && raw.leadRunId ? raw.leadRunId : null,
    leadLink: typeof raw?.leadLink === 'string' && raw.leadLink ? raw.leadLink : null,
    leadOutput: typeof raw?.leadOutput === 'string' ? raw.leadOutput : '',
    scopeNote: typeof raw?.scopeNote === 'string' ? raw.scopeNote : '',
    reviewNote: typeof raw?.reviewNote === 'string' ? raw.reviewNote : '',
    artifacts: Array.isArray(raw?.artifacts)
      ? raw.artifacts.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [],
    error: typeof raw?.error === 'string' && raw.error ? raw.error : null,
    subtasks: Array.isArray(raw?.subtasks) ? raw.subtasks.map(normalizeSubtask) : [],
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

async function requestRunJson<T>(
  url: string,
  options: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await authenticatedFetch(url, options);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new T3ApiError(error instanceof Error ? error.message : 'Network error', {
      isNetworkError: true,
    });
  }

  const data = await readJsonSafely<T & { error?: string }>(response);
  if (!response.ok) {
    throw new T3ApiError(extractErrorMessage(data, response), { status: response.status });
  }
  if (!data) {
    throw new T3ApiError(`Empty response (HTTP ${response.status})`, { status: response.status });
  }
  return data;
}

function getRunsUrl(projectName: string): string {
  return `${getT3ApiPrefix(projectName)}/runs`;
}

function getRunUrl(projectName: string, runId: string): string {
  return `${getRunsUrl(projectName)}/${encodeURIComponent(runId)}`;
}

export async function fetchT3RunsOverview(
  projectName: string,
  signal?: AbortSignal,
): Promise<T3RunsOverviewResponse> {
  const data = await requestRunJson<Partial<T3RunsOverviewResponse>>(getRunsUrl(projectName), {
    method: 'GET',
    signal,
  });

  return {
    available: Boolean(data.available),
    remoteAccessMode: typeof data.remoteAccessMode === 'string' ? data.remoteAccessMode : undefined,
    autoResearchActive: Boolean(data.autoResearchActive),
    models: Array.isArray(data.models) ? data.models : [],
    runs: Array.isArray(data.runs) ? data.runs.map(normalizeRun) : [],
    error: typeof data.error === 'string' && data.error.trim() ? data.error.trim() : undefined,
  };
}

export async function startT3TaskRun(
  projectName: string,
  body: StartT3RunRequest,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(getRunsUrl(projectName), {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeRun(data.run);
}

export async function syncT3TaskRun(
  projectName: string,
  runId: string,
  signal?: AbortSignal,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(getRunUrl(projectName, runId), {
    method: 'GET',
    signal,
  });
  return normalizeRun(data.run);
}

export async function pauseT3TaskRun(
  projectName: string,
  runId: string,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(`${getRunUrl(projectName, runId)}/pause`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return normalizeRun(data.run);
}

export async function resumeT3TaskRun(
  projectName: string,
  runId: string,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(`${getRunUrl(projectName, runId)}/resume`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return normalizeRun(data.run);
}

export async function cancelT3TaskRun(
  projectName: string,
  runId: string,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(`${getRunUrl(projectName, runId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return normalizeRun(data.run);
}

export async function retryT3Subtask(
  projectName: string,
  runId: string,
  subtaskId: string,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(
    `${getRunUrl(projectName, runId)}/subtasks/${encodeURIComponent(subtaskId)}/retry`,
    { method: 'POST', body: JSON.stringify({}) },
  );
  return normalizeRun(data.run);
}

export async function approveT3TaskRun(
  projectName: string,
  runId: string,
  body: ReviewT3RunRequest,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(`${getRunUrl(projectName, runId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeRun(data.run);
}

export async function rejectT3TaskRun(
  projectName: string,
  runId: string,
  body: ReviewT3RunRequest,
): Promise<T3TaskRun> {
  const data = await requestRunJson<{ run?: Partial<T3TaskRun> }>(`${getRunUrl(projectName, runId)}/reject`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeRun(data.run);
}
