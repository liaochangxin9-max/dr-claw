export interface BoardTask {
  nextActionPrompt?: string;
  guidance?: { nextActionPrompt?: string } | null;
  [key: string]: unknown;
}

interface LaunchHandlers<T extends BoardTask> {
  onStartTask?: (prompt: string, task: T) => void;
  onNavigateToChat?: () => void;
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
    onStartTask(prompt, task);
    return;
  }
  onNavigateToChat?.();
}
