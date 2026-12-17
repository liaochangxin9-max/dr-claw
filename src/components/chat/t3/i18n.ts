import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeT3Status } from './types';

export interface T3Strings {
  isZh: boolean;
  brandBadge: string;
  historyLabel: string;
  historyEmpty: string;
  untitledChat: string;
  newChat: string;
  newChatShort: string;
  backToNative: string;
  backToNativeShort: string;
  defaultT3Label: string;
  defaultT3Active: string;
  defaultT3OnHint: string;
  defaultT3OffHint: string;
  openInT3: string;
  openInT3Short: string;
  openInT3Unavailable: string;
  refresh: string;
  refreshing: string;
  dismiss: string;
  copy: string;
  copied: string;
  you: string;
  assistant: string;
  requestedModel: string;
  modelLabel: string;
  effortLabel: string;
  noModelsAvailable: string;
  attachFile: string;
  removeAttachment: string;
  attachmentBudget: (used: string, limit: string) => string;
  dropTextFiles: string;
  send: string;
  sending: string;
  placeholderReady: string;
  placeholderSubmitting: string;
  placeholderRunning: string;
  placeholderApproval: string;
  placeholderWaiting: string;
  placeholderUnknown: string;
  placeholderArchived: string;
  placeholderUnavailable: string;
  placeholderLoading: string;
  hintCtrlEnter: string;
  hintEnter: string;
  emptyTitle: string;
  emptySubtitle: string;
  emptyHintSwitch: string;
  emptyHintAttach: string;
  starterHeading: string;
  starterPrompts: Array<{ id: string; label: string; prompt: string }>;
  projectFilesButton: string;
  projectFilesSearch: string;
  projectFilesLoading: string;
  projectFilesEmpty: string;
  loadingOverview: string;
  loadingChat: string;
  unavailableTitle: string;
  unavailableFallback: string;
  approvalTitle: (count: number) => string;
  approvalDescription: string;
  runningBanner: string;
  waitingBanner: string;
  unknownBanner: string;
  archivedBanner: string;
  failedBanner: string;
  interruptedBanner: string;
  cancelledBanner: string;
  rolledBackBanner: string;
  submittingBanner: string;
  switchLockedRunning: string;
  switchLockedApproval: string;
  switchLockedUnknown: string;
  switchLockedArchived: string;
  switchLockedLoading: string;
  sendFailedNoRetry: string;
  networkErrorNoRetry: string;
  attachmentErrorBinary: (name: string) => string;
  attachmentErrorTooLarge: (name: string) => string;
  attachmentErrorTotalLimit: (name: string) => string;
  attachmentErrorRead: (name: string) => string;
  statusLabel: (status?: string | null) => string;
  effortValueLabel: (effort: string) => string;
  formatRelativeTime: (iso: string) => string;
  pollPausedNotice: string;
}

const ZH_STATUS_MAP: Record<string, string> = {
  completed: '已完成',
  idle: '就绪',
  running: '运行中',
  in_progress: '运行中',
  starting: '启动中',
  queued: '排队中',
  pending: '等待中',
  waiting: '等待回复',
  failed: '执行失败',
  interrupted: '已中断',
  cancelled: '已取消',
  rolled_back: '已回退',
  archived: '已归档',
  unknown: '状态未知',
};

const EN_STATUS_MAP: Record<string, string> = {
  completed: 'Completed',
  idle: 'Idle',
  running: 'Running',
  in_progress: 'Running',
  starting: 'Starting',
  queued: 'Queued',
  pending: 'Pending',
  waiting: 'Waiting',
  failed: 'Failed',
  interrupted: 'Interrupted',
  cancelled: 'Cancelled',
  rolled_back: 'Rolled back',
  archived: 'Archived',
  unknown: 'Unknown',
};

const ZH_EFFORT_MAP: Record<string, string> = {
  none: '无',
  minimal: '极简',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
  default: '默认',
};

const EN_EFFORT_MAP: Record<string, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
  default: 'Default',
};

function createRelativeTimeFormatter(isZh: boolean) {
  return (iso: string): string => {
    if (!iso) return '';
    const ts = Date.parse(iso);
    if (Number.isNaN(ts)) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return isZh ? '刚刚' : 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return isZh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return isZh ? `${diffHour} 小时前` : `${diffHour}h ago`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return isZh ? `${diffDay} 天前` : `${diffDay}d ago`;
    try {
      return new Date(ts).toLocaleDateString(isZh ? 'zh-CN' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return '';
    }
  };
}

export function buildT3Strings(language?: string): T3Strings {
  const isZh = typeof language === 'string' && language.toLowerCase().startsWith('zh');

  if (isZh) {
    return {
      isZh: true,
      brandBadge: 'T3',
      historyLabel: 'T3 对话历史',
      historyEmpty: '当前项目暂无 T3 对话',
      untitledChat: '未命名对话',
      newChat: '新建对话',
      newChatShort: '新建',
      backToNative: '返回原生聊天',
      backToNativeShort: '原生',
      defaultT3Label: '设为默认',
      defaultT3Active: '默认 T3',
      defaultT3OnHint: '已设为默认聊天：打开项目的空白聊天页将直接进入 T3 跨模型对话（点击可取消）',
      defaultT3OffHint: '设为默认聊天：以后打开项目聊天页自动进入 T3 跨模型对话',
      openInT3: '在 T3 中打开',
      openInT3Short: '去 T3',
      openInT3Unavailable: '发送首轮后可在 T3 中打开',
      refresh: '刷新状态',
      refreshing: '正在刷新',
      dismiss: '关闭提示',
      copy: '复制',
      copied: '已复制',
      you: '你',
      assistant: '助手',
      requestedModel: '请求模型',
      modelLabel: '模型',
      effortLabel: '推理强度',
      noModelsAvailable: '暂无可用模型',
      attachFile: '添加文本附件（总计不超过 64 KiB）',
      removeAttachment: '移除附件',
      attachmentBudget: (used, limit) => `附件文本 ${used} / ${limit}`,
      dropTextFiles: '释放以附加文本文件（总计 ≤ 64 KiB）',
      send: '发送',
      sending: '发送中',
      placeholderReady: '输入消息，或附加文本文件…',
      placeholderSubmitting: '正在提交本轮请求…',
      placeholderRunning: '当前轮次运行中，完成后可继续发送或切换模型…',
      placeholderApproval: '存在待审批请求，请前往 T3 处理后再继续…',
      placeholderWaiting: '当前轮次等待在 T3 中回复，完成后可继续…',
      placeholderUnknown: '对话状态未知，请先手动刷新核实状态…',
      placeholderArchived: '该对话已在 T3 中归档，请新建对话或在 T3 中恢复…',
      placeholderUnavailable: 'T3 服务当前不可用',
      placeholderLoading: '正在加载对话状态…',
      hintCtrlEnter: 'Ctrl+Enter 发送 · Enter 换行',
      hintEnter: 'Enter 发送 · Shift+Enter 换行',
      emptyTitle: 'T3 跨模型对话',
      emptySubtitle: '在同一段研究对话中按轮选择不同模型与推理强度，历史与上下文由 T3 托管。',
      emptyHintSwitch: '轮次结束后可自由切换模型',
      emptyHintAttach: '支持附加文本附件或 @ 引用项目文件',
      starterHeading: '常用科研与改稿指令（点击填入输入框，不自动发送）',
      starterPrompts: [
        {
          id: 'revise-manuscript',
          label: '✍️ 逐段改稿润色',
          prompt: '请先阅读项目中的写作规范与术语表（如 AGENTS_论文写作.md），再帮我逐段审阅并润色以下段落（保持公式、数值和术语口径一致，先列出修改建议再改稿）：\n\n',
        },
        {
          id: 'advisor-comments',
          label: '🧾 逐条回复批注',
          prompt: '请阅读当前项目中的老师/审稿人批注稿，按条整理核心问题、核对代码与实验依据，并给出逐条回复与正文修改方案：\n\n',
        },
        {
          id: 'verify-numbers',
          label: '🔍 核对公式与数值',
          prompt: '请核对论文正文与实验代码、结果表（如 01_论文已采用实验、决策记录.tsv）中的符号、公式和关键数值是否一致，列出全部差异与依据：',
        },
        {
          id: 'lit-notes',
          label: '📚 精读文献并入库',
          prompt: '请精读我指定的文献并输出结构化精读笔记与文献对照表，保存到 Survey/reports/（或项目文献目录），便于在「文献」页中直接预览：\n\n',
        },
        {
          id: 'mermaid-map',
          label: '📊 生成研究图谱',
          prompt: '请围绕当前论文的文献脉络或方法逻辑生成一份 Mermaid（.mmd）图谱，保存到 Survey/knowledge-map.mmd，以便在「文献 → 图谱」中可视化查看：',
        },
      ],
      projectFilesButton: '引用项目文件（可直接读取 .docx / .pdf / .py / .tsv）',
      projectFilesSearch: '搜索项目文件（如 当前稿、.docx、.py、.tsv）…',
      projectFilesLoading: '正在扫描项目文件…',
      projectFilesEmpty: '未找到匹配的项目文件',
      loadingOverview: '正在连接 T3…',
      loadingChat: '正在加载对话记录…',
      unavailableTitle: 'T3 服务暂不可用',
      unavailableFallback: '无法连接到本机 T3 服务，请检查 T3 状态后刷新，或返回原生聊天。',
      approvalTitle: (count) => `有 ${count} 项待审批请求，请前往 T3 处理`,
      approvalDescription: '为保证安全，Dr. Claw 不会自动同意审批；处理完成后点击刷新即可继续。',
      runningBanner: '当前轮次运行中，轮次结束前已暂停发送与模型切换。',
      waitingBanner: '当前轮次正在等待用户响应，请前往 T3 查看或点击刷新。',
      unknownBanner: '当前对话状态未知。为防止重复执行，不会自动重发；请手动刷新或前往 T3 核实。',
      archivedBanner: '该对话已在 T3 中归档，无法继续发送或切换模型；可点击“新建”开启新对话或在 T3 中恢复。',
      failedBanner: '上一轮执行失败，可查看错误信息后继续发送或切换模型。',
      interruptedBanner: '上一轮已中断，可继续发送或切换模型。',
      cancelledBanner: '上一轮已取消，可继续发送或切换模型。',
      rolledBackBanner: '上一轮已回退，可继续发送或切换模型。',
      submittingBanner: '正在提交本轮请求，请勿重复发送…',
      switchLockedRunning: '当前轮次尚未结束，暂不可切换模型或推理强度',
      switchLockedApproval: '存在待审批请求，请先回 T3 处理',
      switchLockedUnknown: '对话状态未知，请先刷新核实后再切换',
      switchLockedArchived: '对话已归档，不可切换模型',
      switchLockedLoading: '正在加载对话状态，请稍候',
      sendFailedNoRetry: '发送失败（已停止，不会自动重发）。请确认状态后再操作。',
      networkErrorNoRetry: '网络请求异常，无法确认是否已送达（不会自动重发）。请先刷新核实状态。',
      attachmentErrorBinary: (name) => `「${name}」不是纯文本文件，仅支持文本格式附件。`,
      attachmentErrorTooLarge: (name) => `「${name}」超过 64 KiB 限制。`,
      attachmentErrorTotalLimit: (name) => `添加「${name}」后附件总大小将超过 64 KiB 限制。`,
      attachmentErrorRead: (name) => `无法读取文件「${name}」。`,
      statusLabel: (status) => {
        const key = normalizeT3Status(status);
        return ZH_STATUS_MAP[key] || status || '状态未知';
      },
      effortValueLabel: (effort) => {
        const key = effort.trim().toLowerCase();
        return ZH_EFFORT_MAP[key] || effort;
      },
      formatRelativeTime: createRelativeTimeFormatter(true),
      pollPausedNotice: '连续刷新失败，已暂停自动轮询，请手动点击刷新重试。',
    };
  }

  return {
    isZh: false,
    brandBadge: 'T3',
    historyLabel: 'T3 chat history',
    historyEmpty: 'No T3 chats in this project yet',
    untitledChat: 'Untitled chat',
    newChat: 'New chat',
    newChatShort: 'New',
    backToNative: 'Back to Native Chat',
    backToNativeShort: 'Native',
    defaultT3Label: 'Default',
    defaultT3Active: 'Default T3',
    defaultT3OnHint: 'T3 is your default for new project chats (click to disable)',
    defaultT3OffHint: 'Make T3 Multi-Model Chat your default when opening a new chat tab',
    openInT3: 'Open in T3',
    openInT3Short: 'T3',
    openInT3Unavailable: 'Available after the first turn starts',
    refresh: 'Refresh status',
    refreshing: 'Refreshing',
    dismiss: 'Dismiss',
    copy: 'Copy',
    copied: 'Copied',
    you: 'You',
    assistant: 'Assistant',
    requestedModel: 'Requested model',
    modelLabel: 'Model',
    effortLabel: 'Effort',
    noModelsAvailable: 'No models available',
    attachFile: 'Attach text file (64 KiB max total)',
    removeAttachment: 'Remove attachment',
    attachmentBudget: (used, limit) => `Attachments ${used} / ${limit}`,
    dropTextFiles: 'Drop text files to attach (≤ 64 KiB total)',
    send: 'Send',
    sending: 'Sending',
    placeholderReady: 'Message T3, or attach a text file…',
    placeholderSubmitting: 'Submitting turn…',
    placeholderRunning: 'Turn in progress — sending and switching paused until complete…',
    placeholderApproval: 'Pending approval — please review in T3 before continuing…',
    placeholderWaiting: 'Waiting for response in T3 — refresh after replying…',
    placeholderUnknown: 'Status unknown — refresh to verify before sending…',
    placeholderArchived: 'This thread is archived in T3 — start a new chat or restore it in T3…',
    placeholderUnavailable: 'T3 service is currently unavailable',
    placeholderLoading: 'Loading conversation state…',
    hintCtrlEnter: 'Ctrl+Enter to send · Enter for newline',
    hintEnter: 'Enter to send · Shift+Enter for newline',
    emptyTitle: 'T3 Multi-Model Chat',
    emptySubtitle: 'Switch models and reasoning effort between turns within a single T3-managed conversation.',
    emptyHintSwitch: 'Switch models after each turn settles',
    emptyHintAttach: 'Plain-text attachments or @ project files',
    starterHeading: 'Quick research & revision starters (fills input without sending)',
    starterPrompts: [
      {
        id: 'revise-manuscript',
        label: '✍️ Revise Manuscript',
        prompt: 'Please check the project writing rules and glossary first, then review and polish the following manuscript passage while preserving notation and numerical consistency:\n\n',
      },
      {
        id: 'advisor-comments',
        label: '🧾 Address Comments',
        prompt: 'Please inspect the reviewer/advisor comments in this project, verify each point against our code and results, and propose point-by-point responses and text edits:\n\n',
      },
      {
        id: 'verify-numbers',
        label: '🔍 Verify Equations & Data',
        prompt: 'Please cross-check all equations, symbols, and numerical values in the manuscript against our experiment scripts and result tables, and list any discrepancies:',
      },
      {
        id: 'lit-notes',
        label: '📚 Literature Synthesis',
        prompt: 'Please synthesize the target paper(s) into structured reading notes and a comparison table saved under Survey/reports/ so they appear in the Literature tab:\n\n',
      },
      {
        id: 'mermaid-map',
        label: '📊 Knowledge Graph',
        prompt: 'Please create a Mermaid (.mmd) literature or methodology map for this project and save it to Survey/knowledge-map.mmd so it renders in Literature -> Graphs:',
      },
    ],
    projectFilesButton: 'Reference project file (lets T3 read .docx / .pdf / .py directly)',
    projectFilesSearch: 'Filter project files (e.g. .docx, .py, .tsv)…',
    projectFilesLoading: 'Scanning project files…',
    projectFilesEmpty: 'No matching project files',
    loadingOverview: 'Connecting to T3…',
    loadingChat: 'Loading conversation…',
    unavailableTitle: 'T3 Unavailable',
    unavailableFallback: 'Cannot reach the local T3 service. Refresh to retry or return to native chat.',
    approvalTitle: (count) =>
      count === 1
        ? '1 pending approval request — continue in T3'
        : `${count} pending approval requests — continue in T3`,
    approvalDescription: 'Dr. Claw never auto-approves tool requests. Handle approvals in T3, then refresh.',
    runningBanner: 'Turn is running. Sending and switching models are paused until it finishes.',
    waitingBanner: 'Waiting for user input in T3. Open T3 to respond, then refresh.',
    unknownBanner: 'Conversation status is unknown. Auto-resend is disabled — refresh or check in T3.',
    archivedBanner: 'This thread is archived in T3. Start a new chat or restore it in T3 to continue.',
    failedBanner: 'The last turn failed. You can send a new message or switch models.',
    interruptedBanner: 'The last turn was interrupted. You can send a new message or switch models.',
    cancelledBanner: 'The last turn was cancelled. You can send a new message or switch models.',
    rolledBackBanner: 'The last turn was rolled back. You can send a new message or switch models.',
    submittingBanner: 'Submitting turn request…',
    switchLockedRunning: 'Wait for the current turn to finish before switching model or effort',
    switchLockedApproval: 'Handle pending approvals in T3 before switching',
    switchLockedUnknown: 'Refresh to verify conversation status before switching',
    switchLockedArchived: 'This thread is archived',
    switchLockedLoading: 'Loading conversation state…',
    sendFailedNoRetry: 'Failed to send (will not auto-resend). Check the error before retrying.',
    networkErrorNoRetry: 'Network error — delivery uncertain (will not auto-resend). Refresh to verify state.',
    attachmentErrorBinary: (name) => `"${name}" does not appear to be a plain text file.`,
    attachmentErrorTooLarge: (name) => `"${name}" exceeds the 64 KiB limit.`,
    attachmentErrorTotalLimit: (name) => `Adding "${name}" exceeds the 64 KiB total attachment limit.`,
    attachmentErrorRead: (name) => `Could not read "${name}".`,
    statusLabel: (status) => {
      const key = normalizeT3Status(status);
      return EN_STATUS_MAP[key] || status || 'Unknown';
    },
    effortValueLabel: (effort) => {
      const key = effort.trim().toLowerCase();
      return EN_EFFORT_MAP[key] || effort;
    },
    formatRelativeTime: createRelativeTimeFormatter(false),
    pollPausedNotice: 'Automatic refresh paused after repeated errors. Click refresh to check manually.',
  };
}

export function useT3Strings(): T3Strings {
  const { i18n } = useTranslation();
  return useMemo(() => buildT3Strings(i18n?.language), [i18n?.language]);
}
