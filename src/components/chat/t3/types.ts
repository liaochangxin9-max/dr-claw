export interface T3ChatProps {
  projectName: string;
  initialText?: string;
  initialChatId?: string | null;
  taskDraft?: { text: string };
  onExit: () => void;
  sendByCtrlEnter?: boolean;
}

export interface T3ModelOption {
  provider: string;
  model: string;
  label: string;
  efforts: string[];
  defaultEffort: string;
}

export interface T3ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
  model: string;
  effort: string;
  source?: 'dr-claw' | 't3';
  status?: string;
  archived?: boolean;
  isSubagent?: boolean;
}

export interface T3OverviewResponse {
  models: T3ModelOption[];
  chats: T3ChatSummary[];
  available: boolean;
  hiddenSubagentCount?: number;
  hiddenArchivedCount?: number;
  error?: string;
}

export interface T3Message {
  role: 'user' | 'assistant';
  text: string;
  runId: string;
  model?: string;
}

export interface T3ChatDetail {
  id: string;
  title: string;
  model: string;
  effort: string;
  link: string;
  status: string;
  latestRunId: string | null;
  pendingRequestCount: number;
  messages: T3Message[];
  error?: string;
}

export interface T3TurnRequest {
  id: string;
  requestId: string;
  text: string;
  model: string;
  effort: string;
  previousRunId: string | null;
}

export interface T3TurnResponse {
  id: string;
  error?: string;
}

export interface T3TextAttachment {
  id: string;
  name: string;
  content: string;
  bytes: number;
}

export type T3SettledStatus =
  | 'completed'
  | 'idle'
  | 'failed'
  | 'interrupted'
  | 'cancelled'
  | 'rolled_back';

export const SETTLED_STATUSES: ReadonlySet<string> = new Set<T3SettledStatus>([
  'completed',
  'idle',
  'failed',
  'interrupted',
  'cancelled',
  'rolled_back',
]);

export function normalizeT3Status(status?: string | null): string {
  if (typeof status !== 'string') return 'unknown';
  const trimmed = status.trim().toLowerCase();
  return trimmed || 'unknown';
}

export function isSettledStatus(status?: string | null): boolean {
  return SETTLED_STATUSES.has(normalizeT3Status(status));
}

export function isChatTurnSettled(detail: T3ChatDetail | null): boolean {
  if (!detail) return false;
  const pending = Number.isFinite(detail.pendingRequestCount) ? detail.pendingRequestCount : 0;
  return isSettledStatus(detail.status) && pending <= 0;
}

export function shouldPollChat(detail: T3ChatDetail | null): boolean {
  if (!detail) return false;
  if (normalizeT3Status(detail.status) === 'archived') return false;
  return !isChatTurnSettled(detail);
}

export function getPollIntervalMs(detail: T3ChatDetail | null): number {
  if (!detail) return 3000;
  const status = normalizeT3Status(detail.status);
  const pending = Number.isFinite(detail.pendingRequestCount) ? detail.pendingRequestCount : 0;
  if (pending > 0 || status === 'waiting' || status === 'unknown') {
    return 4000;
  }
  return 2500;
}

export function normalizeProviderLogoKey(provider?: string | null, model?: string | null): string | null {
  const source = `${provider || ''} ${model || ''}`.toLowerCase();
  if (!source.trim()) return null;
  if (source.includes('codex') || source.includes('gpt') || source.includes('openai') || source.includes('o1') || source.includes('o3') || source.includes('o4')) {
    return 'codex';
  }
  if (source.includes('claude') || source.includes('anthropic')) {
    return 'claude';
  }
  if (source.includes('gemini') || source.includes('antigravity') || source.includes('google')) {
    return 'gemini';
  }
  if (source.includes('cursor')) {
    return 'cursor';
  }
  if (source.includes('openrouter')) {
    return 'openrouter';
  }
  return null;
}

export function isSafeT3Link(link?: string | null): boolean {
  if (typeof link !== 'string') return false;
  const trimmed = link.trim();
  if (!trimmed) return false;
  return /^(https?:\/\/|t3[a-z0-9+.-]*:\/\/)/i.test(trimmed);
}

export function pickLatestChat(chats: T3ChatSummary[]): T3ChatSummary | null {
  if (!Array.isArray(chats) || chats.length === 0) return null;
  let latest = chats[0];
  let latestTime = Date.parse(latest.updatedAt || '');

  for (let i = 1; i < chats.length; i += 1) {
    const candidate = chats[i];
    const candidateTime = Date.parse(candidate.updatedAt || '');
    if (!Number.isNaN(candidateTime) && (Number.isNaN(latestTime) || candidateTime > latestTime)) {
      latest = candidate;
      latestTime = candidateTime;
    }
  }
  return latest;
}
