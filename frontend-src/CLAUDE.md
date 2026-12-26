# CLAUDE.md — Studio frontend

Rules for the editor. The rules in [`../CLAUDE.md`](../CLAUDE.md) apply too.

## Editor

- Colors come only from HA theme variables, except swatches of display colors.
- **One look for every element.** Primitives, widgets and containers use the same compact field
  elements, with `Layout` first. Use `ha-form` only for HA's own pickers and nested plot settings.
- Every action is one entry in the command registry (`commands.ts`). Menus, shortcuts and toolbars
  read it.
- Every document change is one undo step.
- Selecting, editing or opening a menu never moves the canvas. No horizontal page scroll. Floating
  UI stays on screen.
- Icon-only controls have an `aria-label` and a tooltip. Focus stays visible. The tree uses
  `role="tree"` / `treeitem`.
- Shortcuts are ignored while typing in a field and while a picker, menu or dialog is open, except
  Escape.

## TypeScript and Lit

- One element per file, `ods-<name>.ts`. `ods-app` owns the dashboard, selection, clipboard and
  history. Children get properties, send typed events (`bubbles`, `composed`) and never change the
  dashboard.
- Pure logic lives in modules without a framework.
- Handlers are named private methods. Split a long `render()` into `render<Part>()` methods.
- No `any`, `@ts-ignore`, `@ts-expect-error` or IIFEs. `as` only at a real boundary (WebSocket
  result, DOM query).
- `@property({ attribute: false })` for objects, `@state()` for internal state, and immutable
  updates.
- Styles belong to an element or the shared style module, never the document. Remove `window` and
  `document` listeners on disconnect or at the end of a gesture.
- UI text lives in `strings.ts`. `tsconfig.json` `include` is an allow-list: add new files.
