import type { AlignTarget } from "./align-selection";
import type { CommandId } from "./commands";
import type { DashboardFileFormat } from "./dashboard-file";
import type { DashboardFormData, DashboardSettings } from "./dashboards";
import type { FullSide } from "./display-fill";
import type { AgreedReview } from "./display-review";
import type { DropPlace } from "./drop-place";
import type { AskedSize } from "./layout-resize";
import type { CellRectangle } from "./grid-layout";
import type { GuideAction } from "./guide";
import type { CanvasRoom } from "./hint-place";
import type { FieldTarget } from "./shared-fields";
import type { SendTarget } from "./send-targets";
import type { SheetHeight } from "./sheet-heights";
import type { ContainerLayout } from "./layout-controls";
import type { RuleEnd } from "./rule-end";
import type { LayoutRuleValues } from "./layout-schema";
import type { PackageReference } from "./package-work";
import type { PhotoPart } from "./photo-part";
import type { ReadyMadeLayout } from "./ready-made-layouts";
import type {
  Binding,
  ImportChoices,
  BrokenDashboard,
  ColumnGrid,
  CheckedDrawing,
  Dashboard,
  DashboardMode,
  DashboardVersion,
  Display,
  DitheringChoice,
  ScheduleChange,
  ScheduledDisplay,
  GridLayout,
  Margins,
  PauseChange,
  AreaStart,
  DisplayRule,
  RuleChange,
  RuleTarget,
  QuietHours,
  Rotation,
  Starter,
  StudioItem,
  WaitingProposal,
  WidgetPick,
} from "./types";
import type { Offset } from "./tree";
import type { Viewport } from "./viewport";

/** The tabs of the editor: visual, the whole dashboard as text, and its generated ODL. */
export type EditorTab = "design" | "yaml" | "code";
/** The parts of the settings that belong to the whole studio. */
export type SettingsTab = "overview" | "displays" | "fonts" | "widgets";
export type EditorView = "dashboards" | EditorTab | "settings";
/** The two tabs of the basic editor: cut the screen into regions, then fill them. */
export type BasicStep = "layout" | "widgets";
/** A panel that a narrow Studio opens from the bar at the bottom. */
export type PanelTabId = "add" | "elements" | "properties" | BasicStep;
export type DashboardAction =
  | "rename"
  | "duplicate"
  | "copy-as-advanced"
  | "settings"
  | "versions"
  | "delete";
export type DashboardDialog = Exclude<
  DashboardAction,
  "duplicate" | "copy-as-advanced" | "settings" | "versions"
>;
/** What to do with a dashboard that somebody else saved or deleted in the meantime. */
export type ConflictChoice = "open" | "copy" | "overwrite";
/** Enough of a dashboard, broken or not, to ask the user about it. */
export type DashboardReference = Pick<Dashboard, "id" | "name">;
/** Why an action of the gallery failed, and the stored dashboard it was about, if any. */
export interface GalleryFailure {
  dashboardId?: string;
  message: string;
}

/**
 * Every intent an element reports to its owner. Children never change the dashboard;
 * they fire one of these and `ods-app` decides. `undefined` means the event has no detail.
 */
export interface OdsEventMap {
  // gallery and dialogs
  "dashboard-new": undefined;
  /** Make a new dashboard from a file; `dashboard-import` is about the open one. */
  "dashboard-new-from-file": undefined;
  /** `area` starts a new rule for a display. */
  "settings-open": { tab: SettingsTab; area?: AreaStart };
  "settings-close": undefined;
  "dashboard-open": { dashboard: Dashboard };
  "proposal-review": { proposal: WaitingProposal };
  /** Which cards are on the screen now, in the order they are shown. */
  "dashboards-seen": { dashboardIds: string[] };
  "dashboard-menu-toggle": { dashboardId: string };
  "dashboard-menu-action": { dashboard: Dashboard; action: DashboardAction };
  "dashboard-rename-input": { name: string };
  "dashboard-rename-commit": undefined;
  "dashboard-rename-cancel": undefined;
  "dashboard-delete-confirm": undefined;
  "dashboard-dialog-close": undefined;
  /** A broken dashboard: ask what is wrong with it, take a copy of it, or delete it. */
  "broken-dashboard-open": { dashboardId: string };
  "broken-dashboard-close": undefined;
  "broken-dashboard-export": { dashboard: BrokenDashboard };
  "broken-dashboard-versions": { dashboard: BrokenDashboard };
  "broken-dashboard-delete": { dashboard: BrokenDashboard };
  // what the displays show by themselves
  "display-open": { deviceId: string };
  /** Whether a part of the settings has input that is lost if the user leaves now. */
  "unsaved-input": {
    part: "margins" | "quietHours" | "shortestInterval" | "rule" | "list";
    isUnsaved: boolean;
  };
  /** Something was changed for one display; what is left out stays as it is. */
  "schedule-change": { changes: ScheduleChange };
  "quiet-hours-change": { hours: QuietHours | null };
  "margins-save": { margins: Margins };
  "sent-picture-close": undefined;
  "battery-mark-change": { shown: boolean };
  "pause-change": { change: PauseChange };
  /** Opens the page where the list of a display is made or edited. */
  "list-edit": undefined;
  "rule-change": { change: RuleChange };
  /** How long a rule lasts, as it is typed. */
  "rule-end-change": { end: RuleEnd };
  /** What starts a rule, as the picker gives it. It can be incomplete. */
  "triggers-change": { triggers: DisplayRule["triggers"] };
  /** Whether something is typed in the picker that it cannot read. */
  "triggers-unread": { isUnread: boolean };
  /** One more that starts the rule, from a shortcut. */
  "trigger-add": { trigger: DisplayRule["triggers"][number] };
  /** The `value` of the choice. */
  "choice-pick": { value: unknown };
  /** Opens the page of a new rule. `show` is what it begins with, if that is known. */
  "rule-add": {
    show?: RuleTarget;
    trigger?: DisplayRule["triggers"][number];
  };
  /** Opens the page of a rule. */
  "rule-edit": { ruleId: string };
  /** The display has now what such a page sent, although no answer said so. */
  "page-stored": undefined;
  /** The way back of a page inside the settings, and its button. */
  "page-leave": undefined;
  "page-save": undefined;
  "update-offer-close": undefined;
  // settings of the open dashboard
  "dashboard-settings-open": undefined;
  "dashboard-settings-apply": {
    settings: DashboardSettings;
    /** What the user agreed to, when the dialog asked something first. */
    agreed?: AgreedReview;
  };
  "dashboard-settings-close": undefined;
  "display-trial-close": undefined;
  /** A color was picked for one that the display lacks. */
  "color-mapping-change": { source: string; color: string | null };
  /** Another display was chosen, or something about it was changed. */
  "display-change": { display: Display };
  /** The user said which way up the display hangs. */
  "rotation-found": { rotation: Rotation };
  "tile-choose": { value: string };
  // earlier versions of a dashboard
  "version-restore": { version: DashboardVersion };
  "versions-close": undefined;
  // what an AI assistant proposes
  /** Puts the reviewed changes in the open dashboard. */
  "proposal-apply": undefined;
  /** Makes a dashboard of its own from the reviewed proposal. */
  "proposal-draft": undefined;
  "proposal-discard": undefined;
  "proposal-close": undefined;
  "new-dashboard-change": { value: Partial<DashboardFormData> };
  "new-dashboard-close": undefined;
  "new-dashboard-mode": { mode: DashboardMode };
  /** A starter for a new dashboard; without one it is empty. */
  "starter-pick": { starter: Starter | undefined };
  "dashboard-create": undefined;
  // the guided start
  "guide-open": undefined;
  "guide-close": undefined;
  /** The display is kept up to date after all, although no answer said so. */
  "guide-kept": undefined;
  /** The display of the guide as it is now. Without one, nobody knows. */
  "guide-display": { display?: ScheduledDisplay };
  "guide-action": { action: GuideAction };
  // header
  "show-dashboards": undefined;
  "dashboard-name-change": { name: string };
  "view-change": { view: EditorTab };
  "toggle-ready": undefined;
  "dashboard-save": undefined;
  "popover-close": undefined;
  "icon-change": { icon: string };
  "image-change": { image: string };
  /** Files for the picture of the selected element; only the first one is taken. */
  "photo-pick": { files: File[] };
  /** Files were let go over the canvas: on an element with a picture, or beside those. */
  "photo-drop": {
    files: File[];
    itemId?: string;
    clientX: number;
    clientY: number;
  };
  "photo-cancel": undefined;
  /** The dialog for an SVG drawing is done, with a checked one or without. */
  "drawing-add": { drawing: CheckedDrawing };
  "drawing-close": undefined;
  /** The dialog for the visible part of the selected photo is opened, or closed again. */
  "photo-part-open": undefined;
  "photo-part-close": undefined;
  /** Without a part, the choice is removed. */
  "photo-part-choose": { part?: PhotoPart };
  "photo-news-close": undefined;
  /** The picture of the selected Image is to be kept in the dashboard itself. */
  "picture-keep": undefined;
  "align-in-parent": { place: string };
  /** The selected element is a touch area of that name; without one it is none. */
  "touch-change": { name?: string };
  /** Whether the pointer is on the settings of touch areas, which the canvas then shows. */
  "touch-hover": { isOver: boolean };
  "anchor-change": { anchor: string };
  "color-change": { color: string | null };
  "primitive-field-change": { key: string; value: unknown };
  /** A setting that the selected elements share has a new value, which is one step. */
  "shared-field-change": { targets: FieldTarget[]; value: unknown };
  /** A section was reset: these fields go back to their defaults, in one step. */
  "primitive-fields-reset": {
    values: Record<string, unknown>;
    dithering?: DitheringChoice;
  };
  "send-to-device": undefined;
  /** The list of displays to send to was opened. */
  "send-menu-open": undefined;
  /** The list was closed, and the button that opened it is gone. */
  "send-menu-gone": undefined;
  "send-choice-change": { deviceIds: string[] };
  "send-to-displays": { targets: SendTarget[] };
  /** The hint about a sent picture was closed. */
  "delivery-status-close": undefined;
  "dashboard-export": { format: DashboardFileFormat };
  "dashboard-import": undefined;
  /** `alsoTemplate`: the group of the file is saved as a template too. */
  "import-confirm": { choices: ImportChoices; alsoTemplate?: boolean };
  "import-leave-out": { ids: string[]; leaveOut: boolean };
  /** The user's entity for one of the file; `undefined` keeps that of the file. */
  "import-entity-choose": { id: string; chosen: string | undefined };
  /** The user's entities for a slot of the file; none leaves it empty. */
  "import-slot-choose": { id: string; chosen: string[] };
  "import-cancel": undefined;
  // the YAML tab
  "yaml-change": { text: string };
  "yaml-apply": undefined;
  "yaml-cancel": undefined;
  // saving
  "conflict-choose": { choice: ConflictChoice };
  "conflict-cancel": undefined;
  // the bar of a narrow Studio
  /** Shows a panel in place of the one that is open; without one the sheet closes. */
  "panel-open": { panel?: PanelTabId };
  "panel-height-change": { height: SheetHeight };
  /** The sheet, or another size of the window, leaves the canvas more or less room. */
  "canvas-room-change": CanvasRoom;
  // library
  "library-collapse": { collapsed: boolean };
  "catalog-add": { value: string };
  /** An element of the library follows the pointer, or does not any more. */
  "catalog-drag":
    | { active: false }
    | { active: true; value: string; clientX: number; clientY: number };
  "catalog-drop": { value: string; clientX: number; clientY: number };
  /** Opens the menu of a template there. */
  "template-menu": { templateId: string; clientX: number; clientY: number };
  /** Asks why a broken template cannot be used. */
  "template-explain": { templateId: string };
  "template-dialog-confirm": { name: string };
  "template-dialog-close": undefined;
  // canvas
  /** `additive` (Shift) adds the item to the selection, or takes it out again. */
  "item-select": { itemId: string; additive?: boolean };
  /** Goes to what a warning is about. */
  "warned-select": { itemId: string };
  /** A marquee or another gesture chose exactly these items. */
  "selection-change": { itemIds: string[] };
  "group-enter": { groupId: string };
  "items-transform": { items: StudioItem[] };
  "gesture-cancel": { before: Dashboard };
  /** `drop` is set when one element was moved: what letting go of it there does. */
  "item-transform-end": {
    before: Dashboard;
    drop?: { itemId: string; place: DropPlace };
  };
  /** An element of a layout was let go, `by` pixels of the display from its place. */
  "item-drop": { itemId: string; place: DropPlace; by: Offset };
  /** A handle of an element of a layout was let go; without a `size` nobody knows it yet. */
  "layout-resize": { itemId: string; size?: AskedSize };
  "item-rename": { itemId: string; name: string };
  /** A right click: on an element of the canvas, on a row of the tree, or on empty canvas. */
  "context-menu": {
    source: "canvas" | "tree" | "empty";
    itemId?: string;
    clientX: number;
    clientY: number;
    /** The display pixel under the pointer, for a menu on the canvas. */
    point?: { x: number; y: number };
  };
  "rename-handled": undefined;
  "help-open": undefined;
  "shortcuts-close": undefined;
  "snap-toggle": undefined;
  "original-colors-toggle": undefined;
  "align-target-change": { target: AlignTarget };
  /** Run a registered command; `itemId` when it is about a particular item. */
  command: { id: CommandId; itemId?: string };
  "viewport-change": Viewport;
  "zoom-change": { zoom: number };
  "zoom-step": { direction: 1 | -1 };
  "zoom-reset": undefined;
  "zoom-fit": undefined;
  // basic editor
  "basic-step-change": { step: BasicStep };
  "region-select": { regionId: string };
  /** A widget was dropped on another region; a widget that is there takes its place. */
  "region-move": { itemId: string; regionId: string };
  /** Two cells were chosen; the regions between them are to become one. */
  "regions-merge": { rectangle: CellRectangle };
  /** A region is to become what it was made of: cells, or the region that was split. */
  "region-break-up": { regionId: string };
  /** The layout with a divider where the pointer has it now; without one the drag ended. */
  "divider-drag": { layout?: GridLayout };
  /** A divider was moved. `press` says which one a key moved, and whether it is held down. */
  "divider-move": {
    layout: GridLayout;
    press?: { divider: string; isHeld: boolean };
  };
  /** A divider is dragged or has the focus, or none is any more. */
  "divider-active": { active: boolean };
  /** One of the ready-made layouts was picked, for the open dashboard or a new one. */
  "ready-made-pick": { layout: ReadyMadeLayout };
  "grid-change": { columns?: number; rows?: number; gap?: number };
  // structure and inspector
  "layers-reorder": {
    itemId: string;
    targetId: string;
    edge: "before" | "after" | "inside";
  };
  "inspector-collapse": { collapsed: boolean };
  "inspector-resize": { width: number };
  "item-number-change": { key: string; value: number };
  "rotation-change": { degrees: number };
  "dithering-change": { choice: DitheringChoice };
  "full-side-change": { side: FullSide; isFull: boolean };
  "display-number-change": {
    key: "padding" | "snapSize";
    value: number;
  };
  "display-background-change": { color: string };
  /** The columns to snap to, or nothing to snap to pixels. */
  "column-grid-change": { grid?: ColumnGrid };
  "widget-options-change": { value: Record<string, unknown> };
  "widget-picks-change": { sourceKey: string; picks: WidgetPick[] };
  "widgets-reload": undefined;
  // packages of widgets
  "files-pick": { files: File[] };
  "package-add": { files: File[] };
  "package-remove": PackageReference;
  "package-confirm": undefined;
  "package-close": undefined;
  "package-result-close": undefined;
  "primitive-change": { value: Record<string, unknown> };
  /** One rule of an automatic layout, of a container or of an element; `null` takes it out. */
  "layout-rule-change": { key: keyof LayoutRuleValues; value: unknown };
  /** Another layout for the elements of a container. */
  "layout-choose": { choice: ContainerLayout };
  "container-background-change": { value: Record<string, unknown> };
  /** `template` is the new expression, `null` for back to the literal, `undefined` to start one. */
  "expression-change": { key: string; template: string | null | undefined };
  /** What a field shows without a template, or `null` for its literal again. */
  "binding-change": { key: string; binding: Binding | null };
  /** The entity that a field of an element depends on. */
  "entity-pick": { entity: string };
  // confirm dialog
  "confirm-accept": undefined;
  "confirm-cancel": undefined;
  "confirm-discard": undefined;
  // small controls
  "field-change": { key: string; value: string };
  "menu-select": { id: string };
  "menu-close": undefined;
}

export type OdsEvent<K extends keyof OdsEventMap> = CustomEvent<OdsEventMap[K]>;

type EmitArguments<K extends keyof OdsEventMap> =
  OdsEventMap[K] extends undefined ? [] : [detail: OdsEventMap[K]];

/** Fire a typed, bubbling, composed event from `host`. */
export const emit = <K extends keyof OdsEventMap>(
  host: HTMLElement,
  name: K,
  ...detail: EmitArguments<K>
): void => {
  host.dispatchEvent(
    new CustomEvent(name, { detail: detail[0], bubbles: true, composed: true })
  );
};
