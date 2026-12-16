import { useEffect, useState } from 'react';
import { api } from '../../../utils/api';
import type { Project } from '../../../types/app';

type ProjectFileNode = {
  name: string;
  type: 'file' | 'directory';
  path?: string;
  children?: ProjectFileNode[];
};

export type SurveyFileCategory = 'papers' | 'reports' | 'graphs' | 'notes';
export type SurveyPreviewKind = 'pdf' | 'markdown' | 'json' | 'text' | 'html' | 'mermaid' | 'unsupported';

export type SurveyFile = {
  id: string;
  name: string;
  absolutePath: string;
  relativePath: string;
  extension: string;
  category: SurveyFileCategory;
  previewKind: SurveyPreviewKind;
};

export type SurveyTask = {
  id: string | number;
  title: string;
  description: string;
  status: string;
  stage: string;
};

type UseSurveyDataResult = {
  papers: SurveyFile[];
  reports: SurveyFile[];
  graphs: SurveyFile[];
  notes: SurveyFile[];
  tasks: SurveyTask[];
  loading: boolean;
  error: string | null;
  refreshToken: number;
  refresh: () => void;
};

const SURVEY_ROOTS = ['Survey/', 'Research/'];
const SURVEY_REFERENCE_ROOTS = ['Survey/references/', 'Research/references/', 'Ideation/references/'];
const EXCLUDED_WORKSPACE_PATH_RE = /(^|\/)(\.[^/]+|node_modules|__pycache__|venv|dist|build|datasets)\//i;
const LITERATURE_DIR_RE = /(^|\/)[^/]*(文献|精读|literature|reference|references|reading|readings|papers|survey|bib)[^/]*\//i;
const SLIDE_OR_ADMIN_DIR_RE = /(^|\/)[^/]*(汇报|presentation|slides|规则|rule|rules)[^/]*\//i;
const REPORT_NAME_RE = /(综述|对照|report|survey|review|summary|benchmark|comparison|matrix)/i;
const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.yaml', '.yml', '.csv', '.tsv', '.bib']);
const JSON_EXTENSIONS = new Set(['.json', '.jsonl']);
const HTML_EXTENSIONS = new Set(['.html', '.htm']);
const GRAPH_EXTENSIONS = new Set(['.json', '.jsonl', '.graphml', '.gml', '.cyjs', '.md', '.txt', '.mmd', '.mermaid', '.html', '.htm']);

function toRelativePath(absolutePath: string, projectRoot: string) {
  const normalizedPath = absolutePath.replace(/\\/g, '/').trim();
  const normalizedRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '');

  if (normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return normalizedPath.slice(normalizedRoot.length + 1);
  }

  return normalizedPath.replace(/^\/+/, '');
}

function getPreviewKind(extension: string): SurveyPreviewKind {
  if (extension === '.pdf') return 'pdf';
  if (HTML_EXTENSIONS.has(extension)) return 'html';
  if (extension === '.mmd' || extension === '.mermaid') return 'mermaid';
  if (extension === '.md') return 'markdown';
  if (JSON_EXTENSIONS.has(extension) || extension === '.graphml' || extension === '.gml' || extension === '.cyjs') {
    return 'json';
  }
  if (TEXT_EXTENSIONS.has(extension)) return 'text';
  return 'unsupported';
}

export function flattenSurveyFiles(nodes: ProjectFileNode[], projectRoot: string): SurveyFile[] {
  const standardFiles: SurveyFile[] = [];
  const allCandidates: Array<{ name: string; absolutePath: string; relativePath: string; extension: string }> = [];

  const visit = (items: ProjectFileNode[]) => {
    items.forEach((item) => {
      if (item.type === 'directory' && Array.isArray(item.children)) {
        visit(item.children);
        return;
      }

      if (item.type !== 'file' || !item.path) {
        return;
      }

      const relativePath = toRelativePath(item.path, projectRoot);
      const normalizedRelativePath = relativePath.replace(/\\/g, '/');
      const baseName = normalizedRelativePath.split('/').pop() || item.name;
      if (baseName.startsWith('.') || baseName.startsWith('~$') || /^~WRL/i.test(baseName)) {
        return;
      }

      const extensionMatch = item.name.match(/(\.[^.]+)$/);
      const extension = extensionMatch ? extensionMatch[1].toLowerCase() : '';
      const lowerRelativePath = normalizedRelativePath.toLowerCase();

      const isSurveyRoot = SURVEY_ROOTS.some((root) => normalizedRelativePath.startsWith(root));
      const isSurveyReferenceRoot = SURVEY_REFERENCE_ROOTS.some((root) => normalizedRelativePath.startsWith(root));

      if (isSurveyRoot || isSurveyReferenceRoot) {
        const isGraph = GRAPH_EXTENSIONS.has(extension)
          && /(graph|network|citation|knowledge-map|literature-map|relations|mermaid)/.test(lowerRelativePath);
        const isReferenceFolder = /\/references?\//.test(lowerRelativePath);
        const isReportFolder = /\/reports?\//.test(lowerRelativePath);

        let category: SurveyFileCategory = 'notes';
        if (isGraph) {
          category = 'graphs';
        } else if (extension === '.pdf' && (isReferenceFolder || isSurveyRoot || isSurveyReferenceRoot)) {
          category = 'papers';
        } else if (isReportFolder) {
          category = 'reports';
        } else if (JSON_EXTENSIONS.has(extension) || TEXT_EXTENSIONS.has(extension) || HTML_EXTENSIONS.has(extension) || extension === '.pdf') {
          category = 'notes';
        } else {
          return;
        }

        standardFiles.push({
          id: normalizedRelativePath,
          name: item.name,
          absolutePath: item.path,
          relativePath: normalizedRelativePath,
          extension,
          category,
          previewKind: getPreviewKind(extension),
        });
        return;
      }

      if (!EXCLUDED_WORKSPACE_PATH_RE.test(normalizedRelativePath)) {
        allCandidates.push({
          name: item.name,
          absolutePath: item.path,
          relativePath: normalizedRelativePath,
          extension,
        });
      }
    });
  };

  visit(nodes);

  if (standardFiles.length > 0) {
    return standardFiles.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  }

  // Fallback for existing research workspaces that store papers/notes outside Survey/ or Research/
  const fallbackFiles: SurveyFile[] = [];
  const hasLitDirPdfs = allCandidates.some(
    (c) => c.extension === '.pdf' && LITERATURE_DIR_RE.test(c.relativePath),
  );

  for (const item of allCandidates) {
    const lowerRel = item.relativePath.toLowerCase();
    const inLitDir = LITERATURE_DIR_RE.test(item.relativePath);
    const inSlideOrAdminDir = SLIDE_OR_ADMIN_DIR_RE.test(item.relativePath);
    const isGraph =
      item.extension === '.mmd'
      || item.extension === '.mermaid'
      || (GRAPH_EXTENSIONS.has(item.extension)
        && /(graph|citation-map|knowledge-map|literature-map|mermaid)/.test(lowerRel));

    let category: SurveyFileCategory | null = null;
    if (isGraph) {
      category = 'graphs';
    } else if (item.extension === '.pdf') {
      if (inLitDir || (!hasLitDirPdfs && !inSlideOrAdminDir)) {
        category = 'papers';
      }
    } else if (item.extension === '.bib') {
      category = 'notes';
    } else if (inLitDir && (item.extension === '.md' || HTML_EXTENSIONS.has(item.extension))) {
      if (item.name.toLowerCase() === 'readme.md') {
        category = 'notes';
      } else if (REPORT_NAME_RE.test(item.name)) {
        category = 'reports';
      } else {
        category = 'notes';
      }
    } else if (inLitDir && (TEXT_EXTENSIONS.has(item.extension) || JSON_EXTENSIONS.has(item.extension))) {
      category = 'notes';
    }

    if (!category) continue;
    fallbackFiles.push({
      id: item.relativePath,
      name: item.name,
      absolutePath: item.absolutePath,
      relativePath: item.relativePath,
      extension: item.extension,
      category,
      previewKind: getPreviewKind(item.extension),
    });
  }

  return fallbackFiles.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

function normalizeTask(rawTask: Record<string, unknown>): SurveyTask | null {
  const rawStage = String(rawTask.stage ?? rawTask.section ?? rawTask.phase ?? '').trim().toLowerCase();
  const title = String(rawTask.title ?? rawTask.name ?? '').trim();
  const description = String(rawTask.description ?? rawTask.details ?? '').trim();
  const status = String(rawTask.status ?? 'pending').trim();
  const inferredStage = rawStage
    || (/(survey|literature|reference|paper review|prior work)/i.test(`${title} ${description}`) ? 'survey' : '');

  if (!title || inferredStage !== 'survey') {
    return null;
  }

  return {
    id: String(rawTask.id ?? title),
    title,
    description,
    status,
    stage: inferredStage,
  };
}

export function useSurveyData(selectedProject: Project | null): UseSurveyDataResult {
  const [papers, setPapers] = useState<SurveyFile[]>([]);
  const [reports, setReports] = useState<SurveyFile[]>([]);
  const [graphs, setGraphs] = useState<SurveyFile[]>([]);
  const [notes, setNotes] = useState<SurveyFile[]>([]);
  const [tasks, setTasks] = useState<SurveyTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const projectName = selectedProject?.name;
    const projectRoot = selectedProject?.path || selectedProject?.fullPath;

    if (!projectName || !projectRoot) {
      setPapers([]);
      setReports([]);
      setGraphs([]);
      setNotes([]);
      setTasks([]);
      setLoading(false);
      setError(null);
      return;
    }

    const abortController = new AbortController();

    const load = async () => {
      setLoading(true);
      setError(null);

      try {
        const [filesResponse, tasksResponse] = await Promise.all([
          api.getFiles(projectName, { maxDepth: 10, signal: abortController.signal }),
          api.get(`/taskmaster/tasks/${encodeURIComponent(projectName)}`),
        ]);

        if (!filesResponse.ok) {
          throw new Error(`files:${filesResponse.status}`);
        }

        const projectTree = (await filesResponse.json()) as ProjectFileNode[];
        const surveyFiles = flattenSurveyFiles(projectTree, projectRoot);

        setPapers(surveyFiles.filter((file) => file.category === 'papers'));
        setReports(surveyFiles.filter((file) => file.category === 'reports'));
        setGraphs(surveyFiles.filter((file) => file.category === 'graphs'));
        setNotes(surveyFiles.filter((file) => file.category === 'notes'));

        if (tasksResponse.ok) {
          const taskPayload = await tasksResponse.json();
          const surveyTasks = Array.isArray(taskPayload?.tasks)
            ? taskPayload.tasks
                .map((task: Record<string, unknown>) => normalizeTask(task))
                .filter(Boolean) as SurveyTask[]
            : [];
          setTasks(surveyTasks);
        } else {
          setTasks([]);
        }
      } catch (loadError) {
        if ((loadError as { name?: string }).name === 'AbortError') {
          return;
        }

        console.error('Failed to load survey data:', loadError);
        setError('load-failed');
        setPapers([]);
        setReports([]);
        setGraphs([]);
        setNotes([]);
        setTasks([]);
      } finally {
        setLoading(false);
      }
    };

    void load();

    return () => {
      abortController.abort();
    };
  }, [refreshToken, selectedProject?.fullPath, selectedProject?.name, selectedProject?.path]);

  return {
    papers,
    reports,
    graphs,
    notes,
    tasks,
    loading,
    error,
    refreshToken,
    refresh: () => setRefreshToken((current) => current + 1),
  };
}
