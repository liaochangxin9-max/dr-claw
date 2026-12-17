import { describe, expect, it } from 'vitest';
import { resolveShortcutDraft, rewriteSlashCommand } from '../shortcutDraft';

const format = (skill: string) => `Use ${skill}.`;

describe('T3 shortcut drafts', () => {
  it('turns a leading slash command into a provider-neutral skill request', () => {
    expect(rewriteSlashCommand('/inno-pipeline-planner ', format)).toBe('Use inno-pipeline-planner.');
    expect(rewriteSlashCommand('/aris-paper-writing draft section 3', format)).toBe(
      'Use aris-paper-writing.\n\ndraft section 3',
    );
  });

  it('leaves ordinary text and paths alone', () => {
    expect(rewriteSlashCommand('Please use the X skill.', format)).toBe('Please use the X skill.');
    expect(rewriteSlashCommand('/ not a command', format)).toBe('/ not a command');
    expect(rewriteSlashCommand('see /data/file.csv', format)).toBe('see /data/file.csv');
  });

  it('applies updater functions to the current draft like setState', () => {
    const prepend = (prev: string) => (prev ? `/autoresearch ${prev}` : '/autoresearch ');
    expect(resolveShortcutDraft('tune headway', prepend, format)).toBe('Use autoresearch.\n\ntune headway');
    expect(resolveShortcutDraft('', prepend, format)).toBe('Use autoresearch.');
    expect(resolveShortcutDraft('old', 'new text', format)).toBe('new text');
  });
});
