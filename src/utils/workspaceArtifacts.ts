/**
 * Which files of an existing research folder (one not laid out in Dr. Claw's
 * stage folders) count as research outputs, and how to group them.
 *
 * A researcher's own folder mixes deliverables with rules for agents, old
 * versions, trial runs and caches. Showing all of it buries the paper and its
 * figures, so the overview and the Research Lab both keep only deliverables
 * and group them under the researcher's own top-level folders.
 */

/** Output file types: documents, figures, tables, slides, references. Code is left to the file tree. */
const OUTPUT_EXT_RE = /\.(pdf|docx?|pptx?|tex|md|csv|tsv|xlsx?|png|jpe?g|svg|bib)$/i;

/** Tool and build folders, matched as whole path segments. */
const TOOL_DIR_SEGMENTS = new Set([
  'node_modules', '__pycache__', 'datasets', 'dataset', 'venv', 'env', 'dist', 'build',
  'cache', 'logs', 'tmp', 'temp', 'old', 'backup', 'backups', 'archive', 'archived',
  'deprecated', 'scratch', 'rules', 'rule',
]);

/** Folder names a researcher uses for superseded or throwaway work, and agent rules. */
const NOISE_DIR_RE = /(历史|归档|备份|旧版|废弃|试跑|草稿箱|临时|规则)/;

/** Agent instructions and navigation notes rather than research. */
const BOILERPLATE_FILE_RE = /^(agents[^/]*|claude|gemini|readme[^/]*|本地导航|导航)\.md$/i;

const FIGURE_EXT_RANK: Record<string, number> = { png: 0, jpg: 1, jpeg: 1, svg: 2 };

export const WORKSPACE_ROOT_GROUP = '';

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isWorkspaceArtifact(relativePath: string): boolean {
  const rel = (relativePath || '').replace(/\\/g, '/');
  const segments = rel.split('/');
  const base = segments.pop() || '';
  if (!base || base.startsWith('.') || base.startsWith('~$') || /^~WRL/i.test(base)) return false;
  if (!OUTPUT_EXT_RE.test(base)) return false;
  if (BOILERPLATE_FILE_RE.test(base)) return false;
  for (const segment of segments) {
    if (segment.startsWith('.')) return false;
    if (TOOL_DIR_SEGMENTS.has(segment.toLowerCase())) return false;
    if (NOISE_DIR_RE.test(segment)) return false;
  }
  return true;
}

/**
 * A figure is often saved as PNG and SVG (and sometimes PDF) side by side.
 * Keep one per folder and name, preferring a format the browser previews.
 */
export function dedupeFigureFormats<T extends { relativePath: string }>(files: T[]): T[] {
  const best = new Map<string, T>();
  const keep = new Set<T>();
  for (const file of files) {
    const rel = file.relativePath.replace(/\\/g, '/');
    const ext = extOf(rel);
    if (!(ext in FIGURE_EXT_RANK)) {
      keep.add(file);
      continue;
    }
    const key = rel.slice(0, rel.length - ext.length - 1).toLowerCase();
    const current = best.get(key);
    if (!current || FIGURE_EXT_RANK[ext] < FIGURE_EXT_RANK[extOf(current.relativePath)]) {
      best.set(key, file);
    }
  }
  const chosen = new Set(best.values());
  return files.filter(file => keep.has(file) || chosen.has(file));
}

export function selectWorkspaceArtifacts<T extends { relativePath: string }>(files: T[]): T[] {
  return dedupeFigureFormats(files.filter(file => isWorkspaceArtifact(file.relativePath)));
}

/** The researcher's own top-level folder; files at the root share one group. */
export function workspaceGroupOf(relativePath: string): string {
  const rel = (relativePath || '').replace(/\\/g, '/');
  const slash = rel.indexOf('/');
  return slash > 0 ? rel.slice(0, slash) : WORKSPACE_ROOT_GROUP;
}

/** Path shown inside a group: without the group folder itself. */
export function pathWithinGroup(relativePath: string): string {
  const rel = (relativePath || '').replace(/\\/g, '/');
  const group = workspaceGroupOf(rel);
  return group ? rel.slice(group.length + 1) : rel;
}

export interface WorkspaceGroup<T> {
  name: string;
  files: T[];
}

/**
 * Group files by top-level folder, keeping each group's incoming order.
 * Folders sort by name, so numbered folders (01_, 02_, …) keep the
 * researcher's own order; root files come last.
 */
export function groupWorkspaceArtifacts<T extends { relativePath: string }>(files: T[]): WorkspaceGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const file of files) {
    const name = workspaceGroupOf(file.relativePath);
    const list = groups.get(name);
    if (list) list.push(file);
    else groups.set(name, [file]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === WORKSPACE_ROOT_GROUP) return 1;
      if (b === WORKSPACE_ROOT_GROUP) return -1;
      return a.localeCompare(b, 'zh-CN', { numeric: true });
    })
    .map(([name, list]) => ({ name, files: list }));
}
