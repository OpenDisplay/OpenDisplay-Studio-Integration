# CLAUDE.md — OpenDisplay Studio

Rules for AI coding agents. This file says **how** we build. Read it and the three documents
below before changing code.

`AGENTS.md` is a link to this file. For coordinated work, use the roles and checks in
[`docs/agent-workflow.md`](docs/agent-workflow.md). Task briefs and local handoffs are working
records; durable decisions belong in the tracked project documents.

**Priority of documents.** When they disagree, the higher one wins:

1. [`VISION.md`](VISION.md): **why** we build, and the principles and hard limits.
2. [`FEATURES.md`](FEATURES.md): **what** each feature does and should do.
3. [`ROADMAP.md`](ROADMAP.md): the **steps**, their order, and how each feature must behave.

**Read [TESTS.md](TESTS.md) before writing, changing, running or reviewing tests.**

Tell the user about a disagreement and update the lower document in the same change. Any other doc
that disagrees with these or with this file is wrong; update it too. Only a roadmap step is
permission to build.

## Lean Taffy across repositories

Read [LAYOUT.md](LAYOUT.md#repository-ownership) and
[milestone 0](ROADMAP.md#milestone-0--lean-taffy) before changing the integration. Keep
coordination documents in Studio. Use `studio_v2` in each checkout, and check the remote and branch
before edits.

| Checkout | Branch tracks | Owns |
|---|---|---|
| Studio | `davelee98/OpenDisplay-Studio-Integration:studio_v2` | Dashboard model, editor, SDK and delivery |
| `../odl-layout` | `OpenDisplay/odl-layout:studio_v2` | Reusable layout API, measurement and geometry |
| `../odl-taffy` | `OpenDisplay/odl-taffy:studio_v2` | The native engine: Taffy binding and wheels |
| `../odl-renderer` | `OpenDisplay/odl-renderer:studio_v2` | Font metrics, drawing and ODL primitives |

- Change reusable layout rules and their fixtures in `odl-layout`, not in Studio.
- Check installed versions and Studio's manifest before relying on a library change; a branch name
  does not select a dependency. Raise Studio's pin only after wheel coverage passes L0.2c and L6.1,
  and record the tested revisions here.

## Always

- **Standing approval for work branches.** Commit and push authorized changes to the assigned
  work branch without asking again. In coordinated work the implementer commits and the
  coordinator pushes. Verify the remote and destination branch before pushing. Never push to
  `main` or force-push. Update `studio_v2` through reviewed pull requests only.
- **Ask before** bumping versions, tagging or releasing.
- **Easy for a beginner comes first** (V2). The Advanced editor follows the reference LVGL designer
  in `docs/design/`. Where the roadmap is silent, do the same as it does. If ODL makes that
  impossible, or it would be hard for a beginner, ask the user and record the answer under
  "Deviations from LVGL" in the roadmap.
- **One change = one roadmap step.** Prefer the order of the open phases in the roadmap. Start a
  later step earlier only when everything it depends on is merged. Tick the step in the same
  change.
- **Log known limits.** Append each limit or defect that is known and accepted to the end of
  [`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) in the same change. Do not read that file unless asked to.
- **No Liquid, TRMNL, HTML or browser rendering.** Everything on a display is ODL drawn by
  `odl-renderer` in the backend.
- **Say `dashboard`** for what the user designs, in UI text, code, file names, tests and docs.
- **Port ideas, not files.** This repo is MIT. If code is ever copied, add its license under
  `licenses/` in the same change.

## Code style

The Home Assistant team reviews all of it, so write it for people to read.

- Formatters decide the format: Prettier and `ruff format`. This includes generated code. Lines are
  at most 100 columns.
- One statement per line. No nested ternaries. Braces around a multi-line `if` / `else`.
- Names say what a thing does, without abbreviations. Functions are short and do one thing.
  Comments explain *why*.
- **No duplication.** Search before writing. Logic used twice becomes a helper, a UI pattern used
  twice becomes an element. Unify similar versions into one.
- **One source of truth.** Primitive definitions, palettes, display profiles, shortcuts, menu
  actions and UI strings each live in one place. Palettes live in `palettes.json`.

## Architecture

```
dashboard ─▶ validate ─▶ expressions ─▶ widget data ─▶ absolute ODL ─▶ odl-renderer ─▶ native colors ─▶ PNG
```

- **The backend PNG is the truth.** The browser never draws ODL. It draws only the overlay
  (selection, handles, guides), from the `itemBounds` the backend returns.
- **Preview and Media Source share one code path** and give the same pixels at every rotation
  except for clearly marked example data (16.6). Only the editor preview may substitute examples
  for source prompts. The editor's picture has a margin to show what hangs out. It is cut off
  for a display.
- **Rendering is bounded** by the semaphore in `rendering.py`. Never add a second render path,
  process or browser. Only exception: `svg_helper.py` turns a pasted SVG drawing into a PNG in a
  short process of its own, within the same semaphore. It is ended after 2 seconds of drawing.
- **Stored state (HA `Store`) is only** what [ARCHITECTURE.md](ARCHITECTURE.md) lists. Ask the user
  before storing anything else. `localStorage` is only for conveniences such as panel widths, in a
  try/catch. A dashboard and its earlier versions may carry one mark: it was saved with changes of
  an assistant. Whether assistants may use Studio is an option of the config entry. Their proposals
  are only in memory.
- **The Code view is clean, flat ODL**: valid fields and absolute coordinates, no editor metadata.
- `custom_components/opendisplay_studio/frontend/` is build output. Never edit it by hand.

## Document model

- TypeScript types and Python validation change together.
- `schemaVersion` stays 1, without migrations, until the first public release of the dashboard
  model. After that, every change needs a migration in `dashboards.py`.
- A stored dashboard that stops validating is never dropped or overwritten. It is kept and shown as
  broken until it validates again, or the user deletes it or saves a valid edit.
- A basic dashboard never becomes advanced in place, or the other way. Only a copy as advanced is
  allowed (ROADMAP 12.7).
- Container geometry is never an expression.
- Items may hang out of the display. The renderer must never fail because of that, and the editor
  never moves items back by itself.

## Primitives and expressions

- `primitives/<type>.yml` defines each type once. Validation, defaults and inspector controls all
  come from it. No branches per type in the inspector or the validator.
- The pinned `odl-renderer` decides what a field means. Record differences from the ODL page in
  `docs/odl-coverage.md`.
- A template lives in the item's `expressions` map, beside the literal, and is stored and exported
  verbatim. Only the backend evaluates it.
- If a template fails, skip the element and return the warning `<name>.<field>: <message>`. Never
  invent a value.
- In a container, a coordinate or `visible` template must be a single `{{ … }}` expression.
- An expression locks dragging or resizing only for the fields it drives (`locks.ts`).

## Widgets

Full contract: [`docs/inklet-spec.md`](docs/inklet-spec.md). How to write one:
[`docs/widget-sdk.md`](docs/widget-sdk.md).

- Built-in packages, those of the user and those of other integrations use the same format and
  loader. The core never treats a widget id specially.
- **Providers fetch, renderers draw.** A renderer is a pure function: no HA, I/O or network. It
  stays inside `ctx.box`, adapts to its size, and draws a message when a source is missing.
- Describe the layout and let `sdk.compose` place it. Use the `sdk` helpers, and `sdk.Look` for the
  shared `appearance` options.
- A broken package is reported and skipped. A missing one keeps its item and draws a placeholder.
- An uploaded package is read as data only. Nothing of it runs or is written to the disk before an
  administrator has confirmed exactly that file.
- Rename, remove or limit an option or source of a released widget only with a new version and a
  migration in `migrations.py`. Never reuse an old key for another meaning.
- Every built-in has `states.yml` (with a `missing-sources` state), `preview.yml` and English
  and German translations. Existing Polish translations stay, but new texts do not need one. After
  changing one, run `python -m scripts.widget_docs`.

## Frontend

**Read [frontend-src/CLAUDE.md](frontend-src/CLAUDE.md) before writing, changing or reviewing
frontend code**, as you read [TESTS.md](TESTS.md) for tests. It has the editor, TypeScript and Lit
rules.

## Python

- Python 3.14, `ruff` with all rules, `mypy` strict. No blanket ignores for new files.
- Async everywhere, no blocking I/O in the event loop. Absolute imports.
- WebSocket commands have a voluptuous schema, `@require_admin` and stable error codes. Validation
  errors raise `DashboardValidationError` and name the item and field.
- The minimum HA version is in `hacs.json`. Check HA internals against it.

## Commands

Use the [development environment](README.md#working-on-the-layout-and-renderer-libraries)
on `studio_v2`.

```bash
# backend (repo root)
python -m ruff check . && python -m ruff format --check .
python -m mypy custom_components/opendisplay_studio scripts

# frontend (frontend-src/)
npm ci
npm run lint          # ESLint, Prettier --check, tsc
npm run format        # fix formatting
npm run build         # writes the committed bundle; commit it with its source
```

Linters, type checks and the build pass before a pull request is opened and on GitHub before
it is merged.

## Release

`manifest.json` holds the version; `frontend-src/package.json` must match, so bump both. Commit
titles become the release notes: imperative, and meaningful to users.
