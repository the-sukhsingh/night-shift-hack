import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { SHORTCUTS } from "../lib/shortcuts.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";

/** Lists the shortcuts that work in the current mode. Opened with the keyboard button or Ctrl+/. */
export function ShortcutsDialog() {
  const open = useBrowcodeStore((s) => s.shortcutsOpen);
  const setOpen = useBrowcodeStore((s) => s.setShortcutsOpen);
  const mode = useBrowcodeStore((s) => s.appMode);
  const shortcutMode = mode === "ide" ? "ide" : "agent";

  const groups = new Map<string, typeof SHORTCUTS>();
  for (const s of SHORTCUTS) {
    if (!s.modes.includes(shortcutMode)) continue;
    groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>{mode === "agent" ? "Agent mode" : "IDE mode"}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-1 pb-1">
          {[...groups.entries()].map(([group, items]) => (
            <section key={group}>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group}</h3>
              <ul className="flex flex-col">
                {items.map((s) => (
                  <li key={s.id} className="flex min-h-9 items-center justify-between gap-4 border-b border-line/60 py-1.5 text-sm last:border-b-0">
                    <span>{s.label}</span>
                    <KbdGroup className="shrink-0">
                      {s.keys.map((k, i) => (
                        <Kbd key={`${k}${i}`}>{k}</Kbd>
                      ))}
                    </KbdGroup>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
