import { authenticatedFetch } from '../../../utils/api';
import type {
  T3ChatDetail,
  T3OverviewResponse,
  T3TurnRequest,
  T3TurnResponse,
} from './types';

export class T3ApiError extends Error {
  status: number | null;
  isNetworkError: boolean;

  constructor(message: string, options: { status?: number | null; isNetworkError?: boolean } = {}) {
    super(message);
    this.name = 'T3ApiError';
    this.status = options.status ?? null;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === 'AbortError'
    : Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `t3-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getT3ApiPrefix(projectName: string): string {
  return `/api/t3/${encodeURIComponent(projectName)}`;
}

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

export async function fetchT3Overview(
  projectName: string,
  signal?: AbortSignal,
  options: { includeHidden?: boolean } = {},
): Promise<T3OverviewResponse> {
  const qs = options.includeHidden ? '?includeSubagents=1&includeArchived=1' : '';
  let response: Response;
  try {
    response = await authenticatedFetch(`${getT3ApiPrefix(projectName)}${qs}`, {
      method: 'GET',
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new T3ApiError(error instanceof Error ? error.message : 'Network error', {
      isNetworkError: true,
    });
  }

  const data = await readJsonSafely<Partial<T3OverviewResponse> & { error?: string }>(response);
  if (!response.ok) {
    throw new T3ApiError(extractErrorMessage(data, response), { status: response.status });
  }

  return {
    models: Array.isArray(data?.models) ? data.models : [],
    chats: Array.isArray(data?.chats) ? data.chats : [],
    available: Boolean(data?.available),
    hiddenSubagentCount: typeof data?.hiddenSubagentCount === 'number' ? data.hiddenSubagentCount : 0,
    hiddenArchivedCount: typeof data?.hiddenArchivedCount === 'number' ? data.hiddenArchivedCount : 0,
    error: typeof data?.error === 'string' && data.error.trim() ? data.error.trim() : undefined,
  };
}

export async function fetchT3Chat(
  projectName: string,
  chatId: string,
  signal?: AbortSignal,
): Promise<T3ChatDetail> {
  let response: Response;
  try {
    response = await authenticatedFetch(
      `${getT3ApiPrefix(projectName)}/${encodeURIComponent(chatId)}`,
      {
        method: 'GET',
        signal,
      },
    );
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new T3ApiError(error instanceof Error ? error.message : 'Network error', {
      isNetworkError: true,
    });
  }

  const data = await readJsonSafely<Partial<T3ChatDetail> & { error?: string }>(response);
  if (!response.ok) {
    throw new T3ApiError(extractErrorMessage(data, response), { status: response.status });
  }

  return {
    id: typeof data?.id === 'string' && data.id ? data.id : chatId,
    title: typeof data?.title === 'string' ? data.title : '',
    model: typeof data?.model === 'string' ? data.model : '',
    effort: typeof data?.effort === 'string' ? data.effort : '',
    link: typeof data?.link === 'string' ? data.link : '',
    status: typeof data?.status === 'string' && data.status.trim() ? data.status.trim() : 'unknown',
    latestRunId: typeof data?.latestRunId === 'string' && data.latestRunId ? data.latestRunId : null,
    pendingRequestCount:
      typeof data?.pendingRequestCount === 'number' && Number.isFinite(data.pendingRequestCount)
        ? Math.max(0, data.pendingRequestCount)
        : 0,
    messages: Array.isArray(data?.messages) ? data.messages : [],
    error: typeof data?.error === 'string' && data.error.trim() ? data.error.trim() : undefined,
  };
}

export async function postT3Turn(
  projectName: string,
  body: T3TurnRequest,
): Promise<T3TurnResponse> {
  let response: Response;
  try {
    response = await authenticatedFetch(`${getT3ApiPrefix(projectName)}/turns`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new T3ApiError(error instanceof Error ? error.message : 'Network error', {
      isNetworkError: true,
    });
  }

  const data = await readJsonSafely<Partial<T3TurnResponse> & { error?: string }>(response);
  if (!response.ok) {
    throw new T3ApiError(extractErrorMessage(data, response), { status: response.status });
  }

  if (typeof data?.error === 'string' && data.error.trim()) {
    throw new T3ApiError(data.error.trim(), { status: response.status });
  }

  return {
    id: typeof data?.id === 'string' && data.id ? data.id : body.id,
  };
}
