import type { SetStateAction } from 'react';

const LEADING_SLASH_COMMAND_RE = /^\/([A-Za-z0-9][\w.-]*)(?:[ \t]+([\s\S]*))?$/;

/**
 * Native shortcut menus insert Claude Code slash commands such as
 * `/inno-pipeline-planner`. T3 may route the turn to Codex or Gemini, which do
 * not expand them, so a leading command becomes a plain "use this skill" ask.
 */
export function rewriteSlashCommand(text: string, formatSkillPrompt: (skill: string) => string): string {
  const match = LEADING_SLASH_COMMAND_RE.exec(text);
  if (!match) return text;
  const rest = (match[2] || '').trim();
  const prompt = formatSkillPrompt(match[1]);
  return rest ? `${prompt}\n\n${rest}` : prompt;
}

export function resolveShortcutDraft(
  previous: string,
  action: SetStateAction<string>,
  formatSkillPrompt: (skill: string) => string,
): string {
  const next = typeof action === 'function' ? action(previous) : action;
  return rewriteSlashCommand(next, formatSkillPrompt);
}
