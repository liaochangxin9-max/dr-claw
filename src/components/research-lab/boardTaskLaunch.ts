export interface BoardTask {
  id?: string | number;
  title?: string;
  nextActionPrompt?: string;
  guidance?: { nextActionPrompt?: string } | null;
  [key: string]: unknown;
}

interface LaunchHandlers<T extends BoardTask> {
  onStartTask?: (prompt: string, task: T) => void;
  onNavigateToChat?: () => void;
}

const STATUS_FOOTER_MARKER = '完成后更新看板：';

/**
 * Stored task prompts are built before the task gets its id, and the
 * status-update rule only lives in .pipeline/AGENT_GUIDE.md, so chat agents
 * finished tasks without marking them. Append the instruction, with the id,
 * whenever a task is sent to a chat.
 */
export function buildTaskChatPrompt(prompt: string, task?: BoardTask | null): string {
  const id = task?.id;
  if (id === undefined || id === null || String(id).trim() === '') return prompt;
  if (prompt.includes(STATUS_FOOTER_MARKER)) return prompt;
  const title = typeof task?.title === 'string' && task.title.trim() ? `（${task.title.trim()}）` : '';
  const footer = [
    `${STATUS_FOOTER_MARKER}按上面的验收标准自查后，把 .pipeline/tasks/tasks.json 中任务 #${id}${title} 的 status 改为 "done"（达标）或 "review"（未达标，在回复里写明差在哪里）。`,
    '这一处写入不受任务中“只读”“不写文件”等限制；先写临时文件再改名，只改这一个字段。回复末尾列出交付物路径。',
  ].join('\n');
  return prompt ? `${prompt}\n\n${footer}` : footer;
}

/**
 * A task card's "go to chat" must carry the task into the chat. Plain
 * navigation only switches views (in the chat sidebar it just changes tabs),
 * so it is the fallback when no task launcher is wired.
 */
export function launchBoardTask<T extends BoardTask>(task: T, { onStartTask, onNavigateToChat }: LaunchHandlers<T>): void {
  // Legacy tasks store the prompt at top level; newer ones nest it under guidance.
  const prompt = task.nextActionPrompt || task.guidance?.nextActionPrompt || '';
  if (onStartTask) {
    onStartTask(buildTaskChatPrompt(prompt, task), task);
    return;
  }
  onNavigateToChat?.();
}
