# Mobile formatting dock — implementation draft

Desktop and mobile share formattingController; no changes to note storage or APIs.
Mobile breakpoint: <=767 CSS px, or coarse pointer <=1024 px. Compact Aa control
when not editing; seven quick controls during editing; non-modal scrollable panel.
Teleport to body to escape workspace overflow. VisualViewport resize/scroll and
layout viewport fallback; no UA sniffing or platform keyboard API dependency.
Safe area is applied when no keyboard is inferred. Focus-based fallback cannot
detect keyboard dismissal if the browser reports no viewport change.

The existing status footer is visually suppressed while editing (its allocated
workspace height is retained); the FAB is hidden. Native formatting commands
are encapsulated, not replaced. Atom actions retain their selection requirements.
No dependency or storage format migration.

## Acceptance checks (manual, not yet executed)
- Android Chrome and iOS Safari: open, type, select bold before typing, toggle off,
  format selected text, move caret, verify active marks, dismiss keyboard, rotate.
- Open expanded panel without keyboard dismissal; scroll it, apply heading then
  normal text; lists, links, atom actions, undo; check last line remains visible.
- Physical keyboard / desktop narrow viewport; resize and zoom; verify no overlap.
- Switch notes, sheet, route; ensure dock disappears and listeners are removed.
- Save/reload, autosave, native and atom undo history, masked field focus.
- Desktop ribbon unchanged except shared controller and additional normal/clear/justify.
- Run npm run lint and npm run build; run viewport unit tests with node --test.
