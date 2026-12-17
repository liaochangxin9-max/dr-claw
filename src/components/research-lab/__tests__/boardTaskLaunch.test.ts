import { describe, expect, it, vi } from 'vitest';
import { buildTaskChatPrompt, launchBoardTask } from '../boardTaskLaunch';

describe('buildTaskChatPrompt', () => {
  it('appends a status-update instruction naming the task id and title', () => {
    const out = buildTaskChatPrompt('Task: Review list', { id: 1, title: 'Review list' });
    expect(out.startsWith('Task: Review list\n\n')).toBe(true);
    expect(out).toContain('.pipeline/tasks/tasks.json');
    expect(out).toContain('#1');
    expect(out).toContain('Review list');
    expect(out).toContain('"done"');
    expect(out).toContain('"review"');
  });

  it('does not append twice and leaves prompts without a task id alone', () => {
    const once = buildTaskChatPrompt('p', { id: 7, title: 't' });
    expect(buildTaskChatPrompt(once, { id: 7, title: 't' })).toBe(once);
    expect(buildTaskChatPrompt('p', { title: 'no id' })).toBe('p');
    expect(buildTaskChatPrompt('p', null)).toBe('p');
  });
});

describe('launchBoardTask', () => {
  it('hands the task and its prompt, with the status footer, to onStartTask', () => {
    const onStartTask = vi.fn();
    const onNavigateToChat = vi.fn();
    const task = { id: 1, title: 'Review list', nextActionPrompt: 'Task: Review list' };

    launchBoardTask(task, { onStartTask, onNavigateToChat });

    expect(onStartTask).toHaveBeenCalledWith(buildTaskChatPrompt('Task: Review list', task), task);
    expect(onNavigateToChat).not.toHaveBeenCalled();
  });

  it('reads the prompt nested under guidance for newer tasks', () => {
    const onStartTask = vi.fn();
    const task = { id: 2, guidance: { nextActionPrompt: 'nested prompt' } };

    launchBoardTask(task, { onStartTask });

    expect(onStartTask.mock.calls[0][0].startsWith('nested prompt\n\n')).toBe(true);
  });

  it('falls back to plain navigation when no task launcher is wired', () => {
    const onNavigateToChat = vi.fn();

    launchBoardTask({ id: 3 }, { onNavigateToChat });

    expect(onNavigateToChat).toHaveBeenCalledTimes(1);
  });
});
