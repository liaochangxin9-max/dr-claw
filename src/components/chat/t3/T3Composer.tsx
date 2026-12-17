import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type Dispatch, type DragEvent, type FormEvent, type KeyboardEvent, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  FileText,
  Gauge,
  Loader2,
  Paperclip,
  Search,
  X,
} from 'lucide-react';
import SessionProviderLogo from '../../SessionProviderLogo';
import ComposerMoreTools from '../view/subcomponents/ComposerMoreTools';
import AutoResearchDropdown from '../view/subcomponents/AutoResearchDropdown';
import SkillDropdown from '../view/subcomponents/SkillDropdown';
import { resolveShortcutDraft } from './shortcutDraft';
import { api } from '../../../utils/api';
import {
  MAX_ATTACHMENT_BYTES,
  TEXT_FILE_ACCEPT,
  formatBytes,
  getTotalAttachmentBytes,
} from './attachments';
import type { T3Strings } from './i18n';
import { summarizeProviderQuota, type ProviderUsageEntry } from './useModelQuotas';
import {
  normalizeProviderLogoKey,
  type T3ModelOption,
  type T3TextAttachment,
} from './types';

interface T3ComposerProps {
  projectName?: string;
  draft: string;
  onDraftChange: (value: string) => void;
  attachments: T3TextAttachment[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  models: T3ModelOption[];
  selectedModel: string;
  selectedEffort: string;
  quotaProviders?: ProviderUsageEntry[] | null;
  onModelChange: (model: string) => void;
  onEffortChange: (effort: string) => void;
  canSend: boolean;
  canSwitchModel: boolean;
  switchLockReason?: string;
  isSubmitting: boolean;
  placeholder: string;
  sendByCtrlEnter: boolean;
  strings: T3Strings;
  onSubmit: () => void;
}

type ProjectFileTreeNode = {
  name: string;
  path?: string;
  type: string;
  children?: ProjectFileTreeNode[];
};

const PICKER_EXCLUDED_RE = /(^|\/)(\.[^/]+|node_modules|__pycache__|venv|dist|build)\//i;

export function collectProjectFilePaths(nodes: ProjectFileTreeNode[], prefix = ''): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    const rel = prefix ? `${prefix}/${node.name}` : node.name;
    if (node.type === 'directory') {
      if (node.name.startsWith('.') || /^(node_modules|__pycache__|venv|dist|build)$/i.test(node.name)) {
        continue;
      }
      if (Array.isArray(node.children)) {
        out.push(...collectProjectFilePaths(node.children, rel));
      }
    } else if (node.type === 'file') {
      if (PICKER_EXCLUDED_RE.test(rel)) continue;
      if (node.name.startsWith('.') || node.name.startsWith('~$') || /^~WRL/i.test(node.name)) continue;
      out.push(rel);
    }
  }
  return out;
}

export default function T3Composer({
  projectName,
  draft,
  onDraftChange,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  models,
  selectedModel,
  selectedEffort,
  quotaProviders = null,
  onModelChange,
  onEffortChange,
  canSend,
  canSwitchModel,
  switchLockReason,
  isSubmitting,
  placeholder,
  sendByCtrlEnter,
  strings,
  onSubmit,
}: T3ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const effortMenuRef = useRef<HTMLDivElement>(null);
  const filePickerRef = useRef<HTMLDivElement>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [filePickerOpen, setFilePickerOpen] = useState(false);
  const [projectFiles, setProjectFiles] = useState<string[] | null>(null);
  const [loadingProjectFiles, setLoadingProjectFiles] = useState(false);
  const [fileFilter, setFileFilter] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const modelListboxId = useId();
  const effortListboxId = useId();
  const { t: tChat } = useTranslation('chat');
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Shortcut menus from the native composer write into the T3 draft; without an
  // attached-prompt slot they fall back to inserting plain text.
  const setDraftFromShortcut: Dispatch<SetStateAction<string>> = useCallback(
    (action) => {
      const next = resolveShortcutDraft(draftRef.current, action, (skill) =>
        tChat('skillShortcuts.promptSingle', { skill }),
      );
      draftRef.current = next;
      onDraftChange(next);
    },
    [onDraftChange, tChat],
  );

  useEffect(() => {
    setProjectFiles(null);
    setFilePickerOpen(false);
    setFileFilter('');
  }, [projectName]);

  const filteredProjectFiles = useMemo(() => {
    const list = projectFiles ?? [];
    const q = fileFilter.trim().toLowerCase();
    const matches = q ? list.filter((p) => p.toLowerCase().includes(q)) : list;
    return matches.slice(0, 40);
  }, [projectFiles, fileFilter]);

  const handleToggleFilePicker = () => {
    if (!projectName || isSubmitting) return;
    setModelOpen(false);
    setEffortOpen(false);
    const nextOpen = !filePickerOpen;
    setFilePickerOpen(nextOpen);
    if (nextOpen && projectFiles === null && !loadingProjectFiles) {
      setLoadingProjectFiles(true);
      api
        .getFiles(projectName, { maxDepth: 6 })
        .then(async (res) => {
          if (!res.ok) throw new Error('files');
          const data = (await res.json()) as ProjectFileTreeNode[];
          setProjectFiles(collectProjectFilePaths(Array.isArray(data) ? data : []));
        })
        .catch(() => {
          setProjectFiles([]);
        })
        .finally(() => {
          setLoadingProjectFiles(false);
        });
    }
  };

  const handleInsertFileRef = (relativePath: string) => {
    const token = `@${relativePath}`;
    const sep = draft.length > 0 && !/\s$/.test(draft) ? ' ' : '';
    onDraftChange(`${draft}${sep}${token} `);
    setFilePickerOpen(false);
    setFileFilter('');
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const currentModelDef = models.find((m) => m.model === selectedModel) || null;
  const efforts = currentModelDef?.efforts ?? [];
  const totalAttachmentBytes = getTotalAttachmentBytes(attachments);

  // Auto-resize textarea height cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 52), 200);
    el.style.height = `${nextHeight}px`;
  }, [draft]);

  // Close menus when switching becomes locked
  useEffect(() => {
    if (!canSwitchModel) {
      setModelOpen(false);
      setEffortOpen(false);
    }
  }, [canSwitchModel]);

  // Close dropdown menus on outside click or Escape
  useEffect(() => {
    if (!modelOpen && !effortOpen && !filePickerOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (modelOpen && !modelMenuRef.current?.contains(event.target as Node)) {
        setModelOpen(false);
      }
      if (effortOpen && !effortMenuRef.current?.contains(event.target as Node)) {
        setEffortOpen(false);
      }
      if (filePickerOpen && !filePickerRef.current?.contains(event.target as Node)) {
        setFilePickerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModelOpen(false);
        setEffortOpen(false);
        setFilePickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modelOpen, effortOpen, filePickerOpen]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    if (sendByCtrlEnter) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (canSend) onSubmit();
      }
    } else if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      if (canSend) onSubmit();
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) onSubmit();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      onAddFiles(event.target.files);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isSubmitting) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isSubmitting) return;
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      onAddFiles(event.dataTransfer.files);
    }
  };

  const currentProviderKey = normalizeProviderLogoKey(currentModelDef?.provider, selectedModel);
  const currentModelDisplay =
    currentModelDef?.label || selectedModel || strings.noModelsAvailable;

  return (
    <div className="shrink-0 px-3 sm:px-4 pb-3 pt-2 bg-background">
      <form onSubmit={handleFormSubmit} className="mx-auto w-full max-w-4xl">
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative rounded-2xl border bg-card shadow-sm transition-colors ${
            isDragging
              ? 'border-ring ring-2 ring-ring/20'
              : 'border-border focus-within:border-muted-foreground/55'
          }`}
        >
          {isDragging && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-background/85 backdrop-blur-sm text-xs font-medium text-foreground">
              {strings.dropTextFiles}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={TEXT_FILE_ACCEPT}
            onChange={handleFileChange}
            className="hidden"
            tabIndex={-1}
          />

          {/* Attached text files strip */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 pb-1">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/70 px-2 py-1 text-xs text-foreground"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="max-w-[160px] sm:max-w-[220px] truncate font-medium" title={att.name}>
                    {att.name}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {formatBytes(att.bytes)}
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`${strings.removeAttachment}: ${att.name}`}
                    title={strings.removeAttachment}
                    className="ml-0.5 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                {strings.attachmentBudget(
                  formatBytes(totalAttachmentBytes),
                  formatBytes(MAX_ATTACHMENT_BYTES),
                )}
              </span>
            </div>
          )}

          {/* Message input */}
          <textarea
            ref={textareaRef}
            value={draft}
            disabled={isSubmitting}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-sm sm:text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
            style={{ minHeight: '52px', maxHeight: '200px' }}
          />

          {/* Bottom compact toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5 pt-0.5">
            {/* Attach text file */}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => fileInputRef.current?.click()}
              title={strings.attachFile}
              aria-label={strings.attachFile}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-45"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            {/* Reference project file (@path) */}
            {projectName && (
              <div ref={filePickerRef} className="relative">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleToggleFilePicker}
                  title={strings.projectFilesButton}
                  aria-label={strings.projectFilesButton}
                  aria-expanded={filePickerOpen}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-45"
                >
                  <AtSign className="h-4 w-4" />
                </button>
                {filePickerOpen && (
                  <div className="absolute bottom-full left-0 z-40 mb-1.5 w-[min(360px,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-lg">
                    <div className="relative mb-1.5">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                      <input
                        type="text"
                        value={fileFilter}
                        onChange={(e) => setFileFilter(e.target.value)}
                        placeholder={strings.projectFilesSearch}
                        autoFocus
                        className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto">
                      {loadingProjectFiles ? (
                        <div className="flex items-center justify-center gap-1.5 py-4 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{strings.projectFilesLoading}</span>
                        </div>
                      ) : filteredProjectFiles.length === 0 ? (
                        <div className="py-4 text-center text-xs text-muted-foreground">
                          {strings.projectFilesEmpty}
                        </div>
                      ) : (
                        filteredProjectFiles.map((relPath) => (
                          <button
                            key={relPath}
                            type="button"
                            onClick={() => handleInsertFileRef(relPath)}
                            title={relPath}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{relPath}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Native shortcuts: auto research workflows and skill shortcuts */}
            <ComposerMoreTools>
              <AutoResearchDropdown setInput={setDraftFromShortcut} textareaRef={textareaRef} />
              <SkillDropdown setInput={setDraftFromShortcut} textareaRef={textareaRef} t={tChat} />
            </ComposerMoreTools>

            {/* Model selector */}
            <div ref={modelMenuRef} className="relative min-w-0">
              <button
                type="button"
                disabled={!canSwitchModel || models.length === 0}
                onClick={() => {
                  setEffortOpen(false);
                  setModelOpen((prev) => !prev);
                }}
                aria-haspopup="listbox"
                aria-expanded={modelOpen}
                aria-controls={modelOpen ? modelListboxId : undefined}
                aria-label={`${strings.modelLabel}: ${currentModelDisplay}`}
                title={!canSwitchModel && switchLockReason ? switchLockReason : currentModelDisplay}
                className="inline-flex h-8 max-w-[180px] sm:max-w-[230px] items-center gap-1.5 rounded-full border border-border/70 bg-background/80 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-55"
              >
                {currentProviderKey && (
                  <SessionProviderLogo provider={currentProviderKey} className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{currentModelDisplay}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>

              {modelOpen && models.length > 0 && (
                <div
                  id={modelListboxId}
                  role="listbox"
                  aria-label={strings.modelLabel}
                  className="absolute bottom-full left-0 z-40 mb-1.5 w-[min(290px,calc(100vw-2rem))] max-h-64 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
                >
                  {models.map((item) => {
                    const isSelected = item.model === selectedModel;
                    const logoKey = normalizeProviderLogoKey(item.provider, item.model);
                    const quota = summarizeProviderQuota(quotaProviders, item.provider, item.model, strings.isZh);
                    const quotaTone =
                      quota.severity === 'depleted'
                        ? 'text-destructive font-medium'
                        : quota.severity === 'warn'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-muted-foreground';
                    return (
                      <button
                        key={`${item.provider}:${item.model}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onModelChange(item.model);
                          setModelOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted ${
                          isSelected ? 'bg-muted text-foreground font-medium' : 'text-foreground'
                        }`}
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {logoKey ? (
                            <SessionProviderLogo provider={logoKey} className="h-3.5 w-3.5" />
                          ) : (
                            <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{item.label || item.model}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">
                            {item.provider}
                          </span>
                          {quota.compactText && (
                            <span className={`block truncate text-[10px] tabular-nums ${quotaTone}`}>
                              {quota.compactText}
                            </span>
                          )}
                        </span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Effort selector */}
            {efforts.length > 0 && (
              <div ref={effortMenuRef} className="relative">
                <button
                  type="button"
                  disabled={!canSwitchModel}
                  onClick={() => {
                    setModelOpen(false);
                    setEffortOpen((prev) => !prev);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={effortOpen}
                  aria-controls={effortOpen ? effortListboxId : undefined}
                  aria-label={`${strings.effortLabel}: ${selectedEffort}`}
                  title={
                    !canSwitchModel && switchLockReason
                      ? switchLockReason
                      : `${strings.effortLabel}: ${strings.effortValueLabel(selectedEffort)}`
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <Gauge className="h-3.5 w-3.5 shrink-0" />
                  <span>{strings.effortValueLabel(selectedEffort || currentModelDef?.defaultEffort || efforts[0])}</span>
                  <ChevronDown className="h-3 w-3 shrink-0" />
                </button>

                {effortOpen && (
                  <div
                    id={effortListboxId}
                    role="listbox"
                    aria-label={strings.effortLabel}
                    className="absolute bottom-full left-0 z-40 mb-1.5 min-w-[130px] rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                  >
                    {efforts.map((effort) => {
                      const isSelected = effort === selectedEffort;
                      return (
                        <button
                          key={effort}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            onEffortChange(effort);
                            setEffortOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted ${
                            isSelected ? 'bg-muted font-medium text-foreground' : 'text-foreground'
                          }`}
                        >
                          <span>{strings.effortValueLabel(effort)}</span>
                          {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Right side: keyboard hint + Submit */}
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden md:inline text-[11px] text-muted-foreground/80">
                {sendByCtrlEnter ? strings.hintCtrlEnter : strings.hintEnter}
              </span>
              <button
                type="submit"
                disabled={!canSend}
                aria-label={isSubmitting ? strings.sending : strings.send}
                title={isSubmitting ? strings.sending : strings.send}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
                )}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
