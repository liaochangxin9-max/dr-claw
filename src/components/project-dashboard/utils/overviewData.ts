import { api } from '../../../utils/api';
import { IS_PLATFORM } from '../../../constants/config';
import type { Project, ProjectSession } from '../../../types/app';
import type { TaskMasterTask } from '../../main-content/types/types';
import { fetchT3Overview } from '../../chat/t3/api';
import type { T3ChatSummary } from '../../chat/t3/types';
import { sessionTime } from './projectSummary';
import { stripInternalContextPrefix } from '../../../utils/sessionFormatting';

export type OutputCategory = 'manuscript' | 'literature' | 'figure' | 'code' | 'doc';
export type OutputFile = { name: string; path: string; relativePath: string; modified?: number; category?: OutputCategory };
type FileNode = { name: string; path: string; type: string; children?: FileNode[]; modified?: string | number };

export type OverviewSessionItem =
  | { kind: 'native'; id: string; title: string; subtitle: string; timestamp: number; session: ProjectSession }
  | { kind: 't3'; id: string; title: string; subtitle: string; timestamp: number; chat: T3ChatSummary };

export type OverviewData = {
  tasks: TaskMasterTask[];
  goal: string;
  goalSourceFile?: string | null;
  files: OutputFile[];
  filesSource?: 'stage' | 'workspace';
  t3Chats: T3ChatSummary[];
  errors: string[];
};

const STAGE_OUTPUT_RE = /^(Survey|Research|Ideation|Experiment|Publication|Promotion|Presentation)\//;
const EXCLUDED_DIRS_RE = /(^|\/)(\.[^/]+|node_modules|__pycache__|datasets|venv|dist|build)\//i;
const WORKSPACE_OUTPUT_EXT_RE = /\.(pdf|docx?|pptx?|tex|md|csv|tsv|xlsx?|png|jpe?g|svg|py|ipynb|r|bib)$/i;
const LITERATURE_PATH_RE = /(^|\/)[^/]*(文献|精读|literature|survey|reference|references|reading)[^/]*\//i;
const MANUSCRIPT_PATH_RE = /(^|\/)[^/]*(论文|当前稿|英文稿|中文定稿|修订稿|批注|汇报|manuscript|publication|presentation|slides|paper)[^/]*\//i;
const BOILERPLATE_MD_RE = /(^|\/)(规则|rules?|docs?)\/|^(agents|claude|readme|本地导航)/i;
const GOAL_FALLBACK_CANDIDATES = ['readme.md', 'agents.md', 'claude.md'];
const t3Enabled = !IS_PLATFORM && import.meta.env.VITE_DR_CLAW_T3_ENABLED !== '0';

export function classifyOutputCategory(relativePath: string): OutputCategory {
  const rel = (relativePath || '').replace(/\\/g, '/');
  const ext = (rel.includes('.') ? rel.split('.').pop()?.toLowerCase() : '') || '';

  if (ext === 'docx' || ext === 'doc' || ext === 'tex' || ext === 'pptx' || ext === 'ppt') {
    return 'manuscript';
  }
  if (ext === 'pdf') {
    return LITERATURE_PATH_RE.test(rel) ? 'literature' : 'manuscript';
  }
  if (ext === 'bib') {
    return 'literature';
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'svg' || ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') {
    return 'figure';
  }
  if (ext === 'py' || ext === 'ipynb' || ext === 'r') {
    return 'code';
  }
  if (ext === 'md' && LITERATURE_PATH_RE.test(rel)) {
    return 'literature';
  }
  return 'doc';
}

function outputPriorityTier(file: OutputFile): number {
  const rel = file.relativePath;
  const cat = file.category ?? classifyOutputCategory(rel);
  if (cat === 'manuscript') {
    if (/(当前稿|英文稿|中文定稿|修订稿|Publication\/)/i.test(rel)) return 0;
    return 1;
  }
  if (cat === 'figure') return 2;
  if (cat === 'literature') return 2;
  if (cat === 'code') return 3;
  if (BOILERPLATE_MD_RE.test(rel)) return 5;
  if (MANUSCRIPT_PATH_RE.test(rel)) return 3;
  return 4;
}

export function flattenFiles(nodes: FileNode[], root: string): OutputFile[] {
  const prefix = root.replace(/\\/g, '/').replace(/\/$/, '') + '/';
  return nodes.flatMap(node => {
    if (node.type === 'directory') return flattenFiles(node.children ?? [], root);
    if (node.type !== 'file') return [];
    const path = node.path.replace(/\\/g, '/');
    const time = node.modified ? new Date(node.modified).getTime() : NaN;
    return [{ name: node.name, path: node.path, relativePath: path.startsWith(prefix) ? path.slice(prefix.length) : path, modified: Number.isFinite(time) ? time : undefined }];
  });
}

function sortByModifiedDesc(list: OutputFile[]): OutputFile[] {
  return [...list].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || a.relativePath.localeCompare(b.relativePath));
}

function sortWorkspaceOutputs(list: OutputFile[]): OutputFile[] {
  return [...list].sort((a, b) => {
    const tierDiff = outputPriorityTier(a) - outputPriorityTier(b);
    if (tierDiff !== 0) return tierDiff;
    return (b.modified ?? 0) - (a.modified ?? 0) || a.relativePath.localeCompare(b.relativePath);
  });
}

export function selectOutputFiles(allFiles: OutputFile[]): { files: OutputFile[]; filesSource: 'stage' | 'workspace' } {
  const stageFiles = allFiles
    .filter(file => STAGE_OUTPUT_RE.test(file.relativePath) && !EXCLUDED_DIRS_RE.test(file.relativePath))
    .map(file => ({ ...file, category: classifyOutputCategory(file.relativePath) }));
  if (stageFiles.length > 0) {
    return { files: sortByModifiedDesc(stageFiles), filesSource: 'stage' };
  }

  const workspaceFiles = allFiles
    .filter(file => {
      if (EXCLUDED_DIRS_RE.test(file.relativePath)) return false;
      const base = file.relativePath.split('/').pop() || file.name;
      if (base.startsWith('.') || base.startsWith('~$') || /^~WRL/i.test(base)) return false;
      return WORKSPACE_OUTPUT_EXT_RE.test(base);
    })
    .map(file => ({ ...file, category: classifyOutputCategory(file.relativePath) }));
  return {
    files: sortWorkspaceOutputs(workspaceFiles),
    filesSource: workspaceFiles.length > 0 ? 'workspace' : 'stage',
  };
}

export function findGoalFallbackPath(allFiles: OutputFile[]): string | null {
  const rootFiles = allFiles.filter(file => !file.relativePath.includes('/'));
  for (const candidate of GOAL_FALLBACK_CANDIDATES) {
    const match = rootFiles.find(file => file.relativePath.toLowerCase() === candidate);
    if (match) return match.relativePath;
  }
  return null;
}

export function extractGoalFromMarkdown(markdown: string, maxLength = 280): string {
  if (typeof markdown !== 'string' || !markdown.trim()) return '';
  let text = markdown.replace(/^\uFEFF/, '');
  // Strip YAML frontmatter
  text = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  // Strip HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  const lines = text.split(/\r?\n/);
  const parts: string[] = [];
  let inCodeBlock = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock || !trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    // Skip badge-only lines or bare images
    if (/^(\[!\[[^\]]*\]\([^)]+\)\]\([^)]+\)|!\[[^\]]*\]\([^)]+\))+$/.test(trimmed)) continue;

    const cleaned = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) continue;
    parts.push(cleaned);
    if (parts.join(' ').length >= maxLength) break;
  }

  const combined = parts.join(' ').trim();
  if (!combined) return '';
  if (combined.length <= maxLength) return combined;
  return `${combined.slice(0, maxLength - 1).trimEnd()}…`;
}

export function mergeOverviewSessions(
  nativeSessions: ProjectSession[],
  t3Chats: T3ChatSummary[],
  defaultTitle: string,
): OverviewSessionItem[] {
  const nativeItems: OverviewSessionItem[] = nativeSessions.map(session => ({
    kind: 'native',
    id: `native:${session.__provider ?? 'unknown'}:${session.id}`,
    title: stripInternalContextPrefix(session.title || session.summary || session.name || defaultTitle) || defaultTitle,
    subtitle: session.__provider || 'session',
    timestamp: sessionTime(session),
    session,
  }));

  const t3Items: OverviewSessionItem[] = t3Chats
    .filter(chat => !chat.isSubagent && !chat.archived)
    .map(chat => {
      const parsed = Date.parse(chat.updatedAt || '');
      const modelSuffix = chat.model ? ` · ${chat.model}` : '';
      return {
        kind: 't3',
        id: `t3:${chat.id}`,
        title: (chat.title || '').trim() || defaultTitle,
        subtitle: `T3${modelSuffix}`,
        timestamp: Number.isFinite(parsed) ? parsed : 0,
        chat,
      };
    });

  return [...t3Items, ...nativeItems].sort((a, b) => b.timestamp - a.timestamp);
}

export async function loadOverview(project: Project): Promise<OverviewData> {
  const errors: string[] = [];
  const [tasksResult, filesResult, t3Result] = await Promise.allSettled([
    api.get(`/taskmaster/tasks/${encodeURIComponent(project.name)}`).then(async response => {
      if (!response.ok) throw new Error('tasks');
      const data = await response.json();
      return Array.isArray(data.tasks) ? data.tasks as TaskMasterTask[] : [];
    }),
    api.getFiles(project.name, { maxDepth: 10 }).then(async response => {
      if (!response.ok) throw new Error('files');
      const data = await response.json();
      return flattenFiles(Array.isArray(data) ? data : [], project.fullPath || project.path || '');
    }),
    t3Enabled
      ? fetchT3Overview(project.name).then(data => (data.available && Array.isArray(data.chats) ? data.chats : []))
      : Promise.resolve([] as T3ChatSummary[]),
  ]);
  const tasks = tasksResult.status === 'fulfilled' ? tasksResult.value : (errors.push('tasks'), []);
  const allFiles = filesResult.status === 'fulfilled' ? filesResult.value : (errors.push('files'), []);
  const t3Chats = t3Result.status === 'fulfilled' ? t3Result.value : [];

  let goal = '';
  let goalSourceFile: string | null = null;
  if (allFiles.some(file => file.relativePath === '.pipeline/docs/research_brief.json')) {
    try {
      const response = await api.readFile(project.name, '.pipeline/docs/research_brief.json');
      if (!response.ok) throw new Error('brief');
      const data = await response.json();
      const brief = JSON.parse(data.content);
      const value = brief?.sections?.ideation?.research_goal;
      goal = typeof value === 'string' ? value.trim() : '';
    } catch { errors.push('brief'); }
  }

  if (!goal) {
    const fallbackPath = findGoalFallbackPath(allFiles);
    if (fallbackPath) {
      try {
        const response = await api.readFile(project.name, fallbackPath);
        if (response.ok) {
          const data = await response.json();
          const excerpt = extractGoalFromMarkdown(data?.content || '');
          if (excerpt) {
            goal = excerpt;
            goalSourceFile = fallbackPath;
          }
        }
      } catch {
        // Fallback doc read is best-effort
      }
    }
  }

  const { files, filesSource } = selectOutputFiles(allFiles);
  return { tasks, goal, goalSourceFile, files, filesSource, t3Chats, errors };
}
