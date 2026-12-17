export const OPEN_T3_CHAT_EVENT = 'dr-claw:open-t3-chat';
export const PREFER_T3_CHAT_KEY = 'dr-claw-prefer-t3-chat';

export interface OpenT3ChatDetail {
  projectName: string;
  chatId: string;
}

export function dispatchOpenT3Chat(projectName: string, chatId: string): void {
  if (typeof window === 'undefined' || !projectName || !chatId) return;
  window.dispatchEvent(
    new CustomEvent<OpenT3ChatDetail>(OPEN_T3_CHAT_EVENT, {
      detail: { projectName, chatId },
    }),
  );
}

export function subscribeOpenT3Chat(handler: (detail: OpenT3ChatDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<OpenT3ChatDetail>).detail;
    if (detail?.projectName && detail?.chatId) {
      handler(detail);
    }
  };
  window.addEventListener(OPEN_T3_CHAT_EVENT, listener);
  return () => window.removeEventListener(OPEN_T3_CHAT_EVENT, listener);
}

export function readPreferT3Chat(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(PREFER_T3_CHAT_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePreferT3Chat(value: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (value) window.localStorage?.setItem(PREFER_T3_CHAT_KEY, '1');
    else window.localStorage?.removeItem(PREFER_T3_CHAT_KEY);
  } catch {
    // ignore storage errors
  }
}
