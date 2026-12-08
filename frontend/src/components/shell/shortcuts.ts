import { useWindowEvent } from '@mantine/hooks';
import { useRef } from 'react';

/** `g` then one of these goes to that page. */
export const GO_TO: Record<string, { to: string; page: string }> = {
  m: { to: '/', page: 'Models' },
  u: { to: '/usage', page: 'Usage' },
  p: { to: '/presets', page: 'Presets' },
  s: { to: '/settings', page: 'Settings' },
};

/** How long after `g` the second key still counts. */
export const SEQUENCE_MS = 1500;

/** Keys the Models page handles itself; listed in the shortcuts dialog. */
export const MODELS_SHORTCUTS: { keys: string[][]; action: string }[] = [
  { keys: [['/']], action: 'Search the models' },
  { keys: [['↑'], ['↓'], ['j'], ['k']], action: 'Move between rows' },
  { keys: [['Home'], ['End']], action: 'First or last row' },
  { keys: [['Enter']], action: 'Open the model’s details' },
  { keys: [['c']], action: 'Copy the model id' },
];

const NOT_TYPED = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);

/** Whether a key press belongs to a field (or a dialog) rather than to the page. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
    return true;
  }
  if (target instanceof HTMLInputElement && !NOT_TYPED.has(target.type)) {
    return true;
  }
  // A dialog, menu or list box has keys of its own (type-ahead, Escape), and the page behind it is not in view.
  return target.closest('[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]') !== null;
}

/**
 * The app-wide keys: `g m`, `g u`, `g p` and `g s` go to a page, `?` opens the shortcuts dialog. Nothing fires while
 * typing in a field, inside a dialog, or with Ctrl, Alt or Cmd held, so browser and system shortcuts pass through.
 */
export function useShortcuts({ onNavigate, onHelp }: { onNavigate: (to: string) => void; onHelp: () => void }) {
  const pressedG = useRef(0);
  useWindowEvent('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
      return;
    }
    if (isTyping(event.target)) {
      return;
    }
    if (event.key === '?') {
      pressedG.current = 0;
      event.preventDefault();
      onHelp();
      return;
    }
    if (event.shiftKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (pressedG.current !== 0 && Date.now() - pressedG.current <= SEQUENCE_MS) {
      pressedG.current = 0;
      const target = GO_TO[key];
      if (target !== undefined) {
        event.preventDefault();
        onNavigate(target.to);
      }
      return;
    }
    pressedG.current = key === 'g' ? Date.now() : 0;
  });
}
