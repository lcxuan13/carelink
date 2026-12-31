import { useSyncExternalStore } from 'react';

interface Toast {
  text: string;
  isError: boolean;
}

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function update(next: Toast | null) {
  current = next;
  for (const listener of listeners) listener();
}

export function showToast(text: string, isError = false) {
  update({ text, isError });
  clearTimeout(timer);
  timer = setTimeout(() => update(null), isError ? 6000 : 3000);
}

export const useToast = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
