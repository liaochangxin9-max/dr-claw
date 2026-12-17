import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FileText, Folder, MessageSquare, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Project, ProjectSession } from '../../../types/app';
import { Button } from '../../ui/button';
import WorkbenchDialog from '../../ui/WorkbenchDialog';
import { projectSummary } from '../utils/projectSummary';
import {
  loadOverview,
  mergeOverviewSessions,
  type OutputCategory,
  type OverviewData,
  type OverviewSessionItem,
  type OutputFile,
} from '../utils/overviewData';
import { formatTimeAgo } from '../../../utils/dateUtils';
import { groupWorkspaceArtifacts, pathWithinGroup } from '../../../utils/workspaceArtifacts';

const OUTPUTS_PER_GROUP = 3;

import { useResearchStatus } from '../utils/useResearchStatus';
import ResearchStatusLabel from './ResearchStatusLabel';

const ResearchLab = lazy(() => import('../../ResearchLab'));
const CodeEditor = lazy(() => import('../../CodeEditor'));
const FilePreview = lazy(() => import('../../chat/view/subcomponents/ChatContextFilePreview'));
type Props = {
  project: Project;
  processingSessions: Set<string>;
  onContinue: (session?: ProjectSession) => void;
  onOpenT3Chat?: (chatId: string) => void;
  onNewSession: () => void;
  onPrepareTask: (prompt: string, stage?: string) => void;
};

export default function ProjectOverview({ project, processingSessions, onContinue, onOpenT3Chat, onNewSession, onPrepareTask }: Props) {
  const { t } = useTranslation('common');
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [outputFilter, setOutputFilter] = useState<'all' | OutputCategory>('all');
  const [showAllOutputs, setShowAllOutputs] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [file, setFile] = useState<OutputFile | null>(null);
  const [editingFile, setEditingFile] = useState<OutputFile | null>(null);
  const fileTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    let cancelled = false;
    setData(null); setFile(null); setEditingFile(null); setShowDetails(false); setOutputFilter('all'); setShowAllOutputs(false); setExpandedGroups({}); setLoading(true);
    loadOverview(project).then(result => { if (!cancelled) { setData(result); setLoading(false); } });
    return () => { cancelled = true; };
  }, [project.name, project.fullPath, refresh]);
  const { statuses, retry: retryStatus } = useResearchStatus([project.name], refresh);
  const summary = projectSummary(project, processingSessions, statuses[project.name]);
  const tasks = data?.tasks ?? [];
  const done = tasks.filter(task => task.status === 'done').length;
  const current = tasks.find(task => task.status === 'in-progress') ?? tasks.find(task => task.status === 'pending');
  const stage = typeof current?.stage === 'string' ? current.stage : '';
  const stageKey = stage === 'research' ? 'survey' : stage === 'presentation' ? 'promotion' : stage;
  const recentSessions = useMemo(
    () => mergeOverviewSessions(summary.sessions, data?.t3Chats ?? [], t('mainContent.newSession')),
    [summary.sessions, data?.t3Chats, t],
  );
  const latestItem = recentSessions[0];
  const openSessionItem = (item?: OverviewSessionItem) => {
    if (!item) {
      onNewSession();
      return;
    }
    if (item.kind === 't3') {
      if (onOpenT3Chat) onOpenT3Chat(item.chat.id);
      else onContinue();
      return;
    }
    onContinue(item.session);
  };
  const allOutputs = data?.files ?? [];
  const filteredOutputs = useMemo(
    () => (outputFilter === 'all' ? allOutputs : allOutputs.filter(item => item.category === outputFilter)),
    [allOutputs, outputFilter],
  );
  const visibleOutputs = showAllOutputs ? filteredOutputs.slice(0, 24) : filteredOutputs.slice(0, 6);
  const outputTabs: Array<{ id: 'all' | OutputCategory; label: string; count: number }> = useMemo(() => {
    const counts: Record<OutputCategory, number> = { manuscript: 0, literature: 0, figure: 0, code: 0, doc: 0 };
    allOutputs.forEach(item => {
      if (item.category) counts[item.category] += 1;
    });
    const tabs: Array<{ id: 'all' | OutputCategory; label: string; count: number }> = [
      { id: 'all', label: t('workbench.outputCategories.all'), count: allOutputs.length },
    ];
    (['manuscript', 'literature', 'figure', 'code', 'doc'] as OutputCategory[]).forEach(cat => {
      if (counts[cat] > 0) {
        tabs.push({ id: cat, label: t(`workbench.outputCategories.${cat}`), count: counts[cat] });
      }
    });
    return tabs;
  }, [allOutputs, t]);
  // An existing research folder is shown under its own top-level folders, a
  // few files each, instead of one long flat list.
  const groupedOutputs = useMemo(
    () => (data?.filesSource === 'workspace' ? groupWorkspaceArtifacts(filteredOutputs) : null),
    [data?.filesSource, filteredOutputs],
  );
  const renderOutput = (output: OutputFile, label: string) => (
    <button key={output.path} onClick={event => { fileTrigger.current = event.currentTarget; setFile(output); }} className="flex w-full items-center gap-3 rounded py-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate text-sm" title={output.relativePath}>{label}</span>{output.modified && <span className="text-xs text-muted-foreground">{formatTimeAgo(new Date(output.modified).toISOString(), new Date(), t)}</span>}<ArrowRight className="h-4 w-4 shrink-0" />
    </button>
  );
  const closeFile = () => { setFile(null); setEditingFile(null); requestAnimationFrame(() => fileTrigger.current?.focus()); };
  const sectionError = (key: string) => data?.errors.includes(key) ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{t('workbench.loadError')} <button className="underline" onClick={() => setRefresh(n => n + 1)}>{t('buttons.retry')}</button></p> : null;
  return (
    <div className="h-full overflow-y-auto bg-background">
      <main className="workbench-page">
        <header className="flex flex-col items-start justify-between gap-4 sm:flex-row">
          <div className="min-w-0 w-full sm:flex-1">
            <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground">{project.displayName}</h1>
            <p className="mt-1 truncate text-xs text-muted-foreground" title={project.fullPath}>{project.fullPath}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="icon" aria-label={t('buttons.refresh')} disabled={loading} onClick={() => setRefresh(n => n + 1)}><RefreshCw className={loading ? 'animate-spin' : ''} /></Button>
            <Button onClick={() => openSessionItem(latestItem)}>{t(latestItem ? 'workbench.continueResearch' : 'workbench.startResearch')}<ArrowRight /></Button>
          </div>
        </header>
        <section className="mt-6 border-y border-border py-5" aria-busy={loading}>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-medium">{t('workbench.researchGoal')}</h2>
            {!loading && data?.goalSourceFile && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {t('workbench.goalFromDoc', { file: data.goalSourceFile })}
              </span>
            )}
          </div>
          {sectionError('brief')}
          <p className="mt-2 max-w-3xl whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{loading ? t('mainContent.loading') : data?.goal || t('workbench.noGoal')}</p>
        </section>
        {/* 2 equal columns + 24px gap fill the available canvas; below 1024px stack. */}
        <div className="grid gap-6 py-6 lg:grid-cols-2">
          <section className="min-w-0">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-medium">{t('workbench.currentWork')}</h2>
              <ResearchStatusLabel running={summary.running} needsAttention={summary.needsAttention} status={statuses[project.name]} onRetry={retryStatus} />
            </div>
            <div className="mt-4">{sectionError('tasks')}</div>
            {loading ? <p role="status" className="text-sm text-muted-foreground">{t('mainContent.loading')}</p> : !data?.errors.includes('tasks') && <>
              <p className="text-sm tabular-nums text-muted-foreground">{tasks.length ? t('workbench.taskProgress', { completed: done, total: tasks.length }) : t('workbench.noPlan')}</p>
              {tasks.length > 0 && <div className="my-3 h-1 rounded-full bg-muted" role="progressbar" aria-label={t('projectDashboard.progressTitle')} aria-valuenow={Math.round(done / tasks.length * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${done / tasks.length * 100}%` }} /></div>}
              {current && <div className="mt-4">
                {stage && <p className="mb-1 text-xs text-muted-foreground">{t(`workbench.stages.${stageKey}`, { defaultValue: stage })}</p>}
                <p className="break-words text-sm font-medium">{current.title || String(current.id)}</p>
                {current.description && <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted-foreground">{current.description}</p>}
              </div>}
            </>}
            <Button variant="outline" className="mt-4" onClick={() => setShowDetails(value => !value)} aria-expanded={showDetails} aria-controls="research-details">{t('workbench.researchDetails')}</Button>
          </section>
          <section className="min-w-0">
            <div className="flex items-center justify-between gap-3"><h2 className="text-base font-medium">{t('workbench.recentSessions')}</h2><Button variant="ghost" size="sm" onClick={onNewSession}>{t('mainContent.newSession')}</Button></div>
            <div className="mt-2 divide-y divide-border">
              {recentSessions.slice(0, 6).map(item => <button key={item.id} onClick={() => openSessionItem(item)} className="flex w-full items-center gap-3 rounded py-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {item.kind === 't3' && <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">T3</span>}
                    <span className="block truncate text-sm">{item.title}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{item.subtitle}</span>
                    {item.timestamp > 0 && <span className="shrink-0">· {formatTimeAgo(new Date(item.timestamp).toISOString(), new Date(), t)}</span>}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>)}
              {!recentSessions.length && <p className="py-3 text-sm text-muted-foreground">{t('workbench.noSessions')}</p>}
            </div>
          </section>
        </div>
        <section className="border-t border-border py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-medium">{t('workbench.outputs')}</h2>
              {!loading && data?.filesSource === 'workspace' && (data?.files.length ?? 0) > 0 && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {t('workbench.workspaceOutputs')}
                </span>
              )}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">{filteredOutputs.length || (data ? 0 : '—')}</span>
          </div>
          {!loading && allOutputs.length > 0 && outputTabs.length > 2 && (
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label={t('workbench.outputs')}>
              {outputTabs.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={outputFilter === tab.id}
                  onClick={() => { setOutputFilter(tab.id); setShowAllOutputs(false); }}
                  className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    outputFilter === tab.id
                      ? 'border-foreground bg-foreground text-background font-medium'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tab.label} <span className="tabular-nums opacity-75">{tab.count}</span>
                </button>
              ))}
            </div>
          )}
          {sectionError('files')}
          {groupedOutputs ? (
            <div className="mt-3 space-y-4">
              {groupedOutputs.map(group => {
                const expanded = expandedGroups[group.name] ?? false;
                const shown = expanded ? group.files : group.files.slice(0, OUTPUTS_PER_GROUP);
                return (
                  <div key={group.name || '__root__'}>
                    <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                      <Folder className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{group.name || t('workbench.rootFolder')}</span>
                      <span className="tabular-nums opacity-75">{group.files.length}</span>
                    </div>
                    <div className="mt-1 divide-y divide-border">
                      {shown.map(output => renderOutput(output, pathWithinGroup(output.relativePath)))}
                    </div>
                    {group.files.length > OUTPUTS_PER_GROUP && (
                      <Button variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => setExpandedGroups(prev => ({ ...prev, [group.name]: !expanded }))}>
                        {expanded ? t('workbench.showLessOutputs') : t('workbench.showMoreOutputs', { count: group.files.length - OUTPUTS_PER_GROUP })}
                      </Button>
                    )}
                  </div>
                );
              })}
              {!loading && !data?.errors.includes('files') && !filteredOutputs.length && <p className="py-3 text-sm text-muted-foreground">{t('workbench.noOutputs')}</p>}
            </div>
          ) : (
          <div className="mt-2 divide-y divide-border">
            {visibleOutputs.map(output => renderOutput(output, output.relativePath))}
            {!loading && !data?.errors.includes('files') && !filteredOutputs.length && <p className="py-3 text-sm text-muted-foreground">{t('workbench.noOutputs')}</p>}
          </div>
          )}
          {!groupedOutputs && filteredOutputs.length > 6 && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" onClick={() => setShowAllOutputs(prev => !prev)}>
                {showAllOutputs ? t('workbench.showLessOutputs') : t('workbench.showMoreOutputs', { count: Math.min(filteredOutputs.length, 24) - 6 })}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowDetails(true)}>{t('workbench.researchDetails')}</Button>
            </div>
          )}
        </section>
        {showDetails && <section id="research-details" className="min-h-96 border-t border-border"><Suspense fallback={<p role="status">{t('mainContent.loading')}</p>}><ResearchLab selectedProject={project} onNavigateToChat={() => openSessionItem(latestItem)} onFileOpen={undefined} onStartTask={(prompt: string, task: { title?: string; stage?: string }) => onPrepareTask(prompt || t('workbench.taskDraft', { title: task?.title || '' }), task?.stage)} /></Suspense></section>}
        {file && <WorkbenchDialog title={file.name} size="wide" onClose={closeFile}><Suspense fallback={<p role="status">{t('mainContent.loading')}</p>}><FilePreview embedded projectName={project.name} file={{ name: file.name, relativePath: file.relativePath, absolutePath: file.path }} onOpenInEditor={() => { setEditingFile(file); setFile(null); }} /></Suspense></WorkbenchDialog>}
        {editingFile && <Suspense fallback={<p role="status">{t('mainContent.loading')}</p>}><CodeEditor file={{ name: editingFile.name, path: editingFile.path, projectName: project.name }} projectPath={project.fullPath} selectedProject={project} onClose={closeFile} /></Suspense>}
      </main>
    </div>
  );
}
