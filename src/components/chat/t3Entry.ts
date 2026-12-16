import type { ChatMessage } from './types/types';
import { getMessageReplayContent } from './utils/chatMessages';

// An explicit, editable excerpt. Never include hidden reasoning, tool output,
// file payloads or system prompts from a native provider's session.
export function t3Excerpt(messages: ChatMessage[], draft: string) {
  const lines = messages
    .filter(m => ['user', 'assistant'].includes(m.type) && !m.isToolUse && !m.toolResult &&
      !m.isThinking && !m.isStreaming && !m.isSuperseded && !m.isSkillContent)
    .map(m => ({ role: m.type, text: getMessageReplayContent(m).trim() }))
    .filter(m => m.text)
    .slice(-12)
    .map(m => `[${m.role}] ${m.text}`);
  const history = lines.join('\n\n').slice(-20000);
  return [history, draft.trim()].filter(Boolean).join('\n\n');
}
