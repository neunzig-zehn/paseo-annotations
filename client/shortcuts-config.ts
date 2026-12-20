/** Default keyboard shortcut combos registered with Paseo (>0.19.2). */
export const SHORTCUT_COMBOS = {
  add: "Mod+L",
  ask: "Mod+Shift+L",
  copy: "Mod+Shift+C",
  delete: "Mod+Shift+X",
  send: "Mod+Shift+Enter",
  clear: "Alt+Shift+Backspace",
  next: "Mod+Alt+]",
  previous: "Mod+Alt+[",
} as const;

export type ShortcutActionId = keyof typeof SHORTCUT_COMBOS;
