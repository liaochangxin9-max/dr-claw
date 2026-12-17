import { describe, expect, it, vi } from 'vitest';
import { launchBoardTask } from '../boardTaskLaunch';

describe('launchBoardTask', () => {
  it('hands the task and its prompt to onStartTask so the chat gets the task', () => {
    const onStartTask = vi.fn();
    const onNavigateToChat = vi.fn();
    const task = { id: 1, title: 'Review list', nextActionPrompt: 'Task: Review list' };

    launchBoardTask(task, { onStartTask, onNavigateToChat });

    expect(onStartTask).toHaveBeenCalledWith('Task: Review list', task);
    expect(onNavigateToChat).not.toHaveBeenCalled();
  });

  it('reads the prompt nested under guidance for newer tasks', () => {
    const onStartTask = vi.fn();
    const task = { id: 2, guidance: { nextActionPrompt: 'nested prompt' } };

    launchBoardTask(task, { onStartTask });

    expect(onStartTask).toHaveBeenCalledWith('nested prompt', task);
  });

  it('falls back to plain navigation when no task launcher is wired', () => {
    const onNavigateToChat = vi.fn();

    launchBoardTask({ id: 3 }, { onNavigateToChat });

    expect(onNavigateToChat).toHaveBeenCalledTimes(1);
  });
});
