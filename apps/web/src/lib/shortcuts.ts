export type ShortcutMode = "agent" | "ide";

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const MOD = isMac ? "⌘" : "Ctrl";
const ALT = isMac ? "⌥" : "Alt";
const SHIFT = isMac ? "⇧" : "Shift";

export interface ShortcutDef {
  id: string;
  label: string;
  /** Keys as shown to the user, one token per key cap. */
  keys: string[];
  modes: ShortcutMode[];
  group: "Layout" | "Chats" | "Panels" | "Editor" | "Help";
}

/**
 * Every shortcut the app handles. The key handler in `use-app-shortcuts.ts` implements these
 * ids, and the help dialog lists them, so a new shortcut belongs here first.
 *
 * Letter shortcuts match the physical key (`event.code`), so Option and AltGr layouts work.
 */
export const SHORTCUTS: ShortcutDef[] = [
  { id: "toggle-chats", label: "Show or hide chats", keys: [MOD, "B"], modes: ["agent"], group: "Layout" },
  { id: "toggle-sidebar", label: "Show or hide sidebar", keys: [MOD, "B"], modes: ["ide"], group: "Layout" },
  { id: "toggle-side-panel", label: "Show or hide side panel", keys: [MOD, ALT, "B"], modes: ["agent"], group: "Layout" },
  { id: "toggle-agent-chat", label: "Show or hide agent chat", keys: [MOD, ALT, "B"], modes: ["ide"], group: "Layout" },
  { id: "toggle-terminal", label: "Show or hide terminal", keys: [MOD, "`"], modes: ["agent", "ide"], group: "Panels" },
  { id: "panel-changes", label: "Open changes", keys: [MOD, SHIFT, "D"], modes: ["agent"], group: "Panels" },
  { id: "panel-git", label: "Open source control", keys: [MOD, SHIFT, "G"], modes: ["agent"], group: "Panels" },
  { id: "new-chat", label: "New chat", keys: [MOD, ALT, "N"], modes: ["agent"], group: "Chats" },
  { id: "prev-chat", label: "Previous chat", keys: [ALT, "↑"], modes: ["agent"], group: "Chats" },
  { id: "next-chat", label: "Next chat", keys: [ALT, "↓"], modes: ["agent"], group: "Chats" },
  { id: "focus-composer", label: "Focus the message box", keys: ["/"], modes: ["agent"], group: "Chats" },
  { id: "quick-open", label: "Go to file", keys: [MOD, "P"], modes: ["ide"], group: "Editor" },
  { id: "search-files", label: "Search in files", keys: [MOD, SHIFT, "F"], modes: ["ide"], group: "Editor" },
  { id: "save", label: "Save file", keys: [MOD, "S"], modes: ["ide"], group: "Editor" },
  { id: "shortcuts", label: "Keyboard shortcuts", keys: [MOD, "/"], modes: ["agent", "ide"], group: "Help" },
];

/** The key caps for a shortcut id and mode, for tooltips. */
export function shortcutKeys(id: string, mode: ShortcutMode): string[] | undefined {
  return SHORTCUTS.find((s) => s.id === id && s.modes.includes(mode))?.keys;
}
