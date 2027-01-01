import type { TurnUnit } from "./list-draft";
import type { EndKind } from "./rule-end";
import { timeAgo } from "./time-ago";
import type {
  DitherMode,
  FullColorReason,
  Move,
  RefreshMode,
  RuleErrorCode,
  RuleProblem,
  ScheduledDisplay,
  ScheduleErrorCode,
  SendCause,
  SendFailure,
  TestPictureKind,
  WaitingReason,
} from "./types";

/**
 * Every piece of text the panel shows, in English. Elements and helpers import from here;
 * nothing else writes user-facing text. Strings with a value are functions.
 */

const size = (width: number, height: number): string => `${width} × ${height}`;

/** The switch of a display. Other texts name it. */
const keepUpToDate = "Keep up to date";

/** One that is damaged can have a single entry left. */
const dashboardCount = (count: number): string =>
  `${count} ${count === 1 ? "dashboard" : "dashboards"}`;

export const strings = {
  common: {
    turnRight: "Turn 90° to the right",
    increase: "Increase",
    decrease: "Decrease",
    cancel: "Cancel",
    close: "Close",
    apply: "Apply",
    applying: "Applying…",
    nameTooLong: (most: number): string =>
      `The name is too long. It can have at most ${most} characters.`,
    auto: "Auto",
    size,
    sizeInPixels: (width: number, height: number): string =>
      `${size(width, height)} px`,
    milliseconds: (value: number): string => `${value.toFixed(1)} ms`,
    save: "Save",
    saving: "Saving…",
  },

  commands: {
    undo: "Undo",
    redo: "Redo",
    delete: "Delete",
    hide: "Hide",
    show: "Show",
    lock: "Lock",
    unlock: "Unlock",
    group: "Make group",
    ungroup: "Ungroup",
    enterGroup: "Enter group",
    exitGroup: "Exit group",
    convertWidget: "Convert to elements…",
    saveTemplate: "Save as template…",
    renameTemplate: "Rename…",
    deleteTemplate: "Delete…",
    exportGroup: "Export as file",
    insertGroup: "Insert from file…",
    deselect: "Deselect",
    copy: "Copy",
    cut: "Cut",
    paste: "Paste",
    pasteHere: "Paste here",
    duplicate: "Duplicate",
    rename: "Rename",
    bringToFront: "Bring to front",
    sendToBack: "Send to back",
    moveUp: "Move up",
    moveDown: "Move down",
    moveUpInOrder: "Move up",
    moveDownInOrder: "Move down",
    moveToStart: "Move to start",
    moveToEnd: "Move to end",
    align: {
      left: "Align left edges",
      center: "Align centers horizontally",
      right: "Align right edges",
      top: "Align top edges",
      middle: "Align centers vertically",
      bottom: "Align bottom edges",
    },
    distribute: {
      horizontal: "Space out evenly, left to right",
      vertical: "Space out evenly, top to bottom",
    },
    selectAll: "Select all",
    matchSize: { width: "Same width", height: "Same height" },
    cannotTurn:
      "This cannot be turned: it is locked, in an automatic layout, has full width or height, or an expression sets its rotation.",
    matchSizeOf: {
      width: (name: string): string => `As wide as ${name}`,
      height: (name: string): string => `As tall as ${name}`,
    },
    save: "Save dashboard",
    toggleCode: "Switch between design and ODL",
    tryDisplay: "Try another display",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    zoomReset: "Reset zoom",
    showShortcuts: "Keyboard shortcuts",
    nudge: {
      left: "Nudge left",
      right: "Nudge right",
      up: "Nudge up",
      down: "Nudge down",
    },
    split: {
      columns: "Side by side",
      rows: "One above the other",
    },
    moveToRegion: {
      left: "Move to the region on the left",
      right: "Move to the region on the right",
      up: "Move to the region above",
      down: "Move to the region below",
    },
  },

  app: {
    exportFailed: "Could not export the dashboard",
    importFailed: "Could not read the file",
    notADashboardFile: "This is not a dashboard file",
    importStopped:
      "The dashboard was not imported, because you went on with something else. " +
      "You can choose the file again.",
    fileTooNew:
      "The file was made by a newer version of Studio. Update Studio, then try again.",
    fileTooLarge: (size: string): string =>
      `The file is too large. It can be at most ${size}.`,
    contentTooLarge: (size: string): string =>
      `The file holds too much. It can hold at most ${size}.`,
    invalidFallbackSize: (name: string) =>
      `${name}.widget.fallbackSize: width and height must be whole numbers from 1 to 4096`,
    fileTooDeep: "The file is nested too deeply to be read",
    notAJsonFile: "The file is not a JSON file",
    notAYamlFile: "The file is not a YAML file",
    numberNotFinite:
      "The file has a number that is too large or is not a number",
    fileIsBasic:
      "The file holds a Basic dashboard, and this one is Advanced. Use Import in the list of dashboards to make a new dashboard from it.",
    fileIsAdvanced:
      "The file holds an Advanced dashboard, and this one is Basic. Use Import in the list of dashboards to make a new dashboard from it.",
    fileHasNoMode:
      "The file comes from an older version of Studio and does not say which editor it is for, so it cannot replace a Basic dashboard. Use Import in the list of dashboards to make a new Advanced dashboard from it.",
    fileLostGrid:
      "The file comes from an older version of Studio, which did not save the grid of a Basic dashboard. Use Import in the list of dashboards to make a new Advanced dashboard from it.",
    addressStays:
      "A widget uses a web address by default, so the address cannot be left out. Import the file again and keep it, or cancel.",
    entityDoesNotFit:
      "An entity you chose does not fit everything that uses it. Nothing was imported. Import the file again and choose another one.",
    entityNotHere:
      "An entity you chose is no longer in Home Assistant. Nothing was imported. Import the file again.",
    choiceNotInFile: "The choices do not match the file. Import it again.",
    tooManyAddresses: (limit: number): string =>
      `The file has more than ${limit} different web addresses. ` +
      "Nobody can check so many, so it cannot be imported.",
    imported: (count: number): string => `Imported ${count} elements`,
    loading: "Loading OpenDisplay Studio…",
    loadFailed: "Could not load OpenDisplay Studio",
    createFailed: "Could not create the dashboard",
    mayBeCreated:
      "No answer came, so the dashboard may already be in the list. Close this and look there before you try again.",
    mayBeCreatedListOld:
      "No answer came, so the dashboard may already be stored, and the list could not be loaded. Reload the page and look there before you try again.",
    sendFailed: "Could not send the dashboard to the device",
    saveUnconfirmed:
      "Couldn’t confirm the save. Your edits are still here. Try again.",
    saveFailed: "Could not save the dashboard",
    layoutDoesNotFit:
      "The layout does not fit the display. With these gaps and this padding, a widget would lie too far outside it, or a region would have no room. Use fewer columns, rows or split regions, or a smaller Gap or Outer padding.",
    modeIsFixed:
      "A dashboard stays Basic or Advanced. Create a new dashboard for the other editor.",
    dashboardChanged:
      "This dashboard was changed or deleted somewhere else. Reload the page to see how it is now.",
    newerLoaded:
      "This dashboard was saved somewhere else in the meantime, so your change was not saved. You see the newest version now. Check it and make your change again.",
    newerIsBroken:
      "This dashboard was saved somewhere else in the meantime, so your change was not saved. The newest version cannot be opened here. Select it to see what you can do.",
    deleteFailed: "Could not delete the dashboard",
    renameFailed: "Could not rename the dashboard",
    duplicateFailed: "Could not duplicate the dashboard",
    copyAsAdvancedFailed: "Could not copy the dashboard as Advanced",
    settingsFailed: "Could not update dashboard settings",
    previewFailed: "Could not render the preview",
    renameEmpty: "Dashboard name cannot be empty",
    discardChanges: "Discard unsaved dashboard changes?",
    unsupportedPrimitive: (type: string): string =>
      `Unsupported primitive type: ${type || "(empty)"}`,
    confirmRemoval: "Confirm removal",
    deleteElementTitle: (name: string): string => `Delete ${name}?`,
    deleteElementsTitle: (count: number): string => `Delete ${count} elements?`,
    deleteContainerBody:
      "This removes the container and everything in it. You can restore it with Undo.",
    deleteElementBody:
      "This removes the element from the dashboard. You can restore it with Undo.",
    deleteElement: "Delete element",
  },

  conflict: {
    eyebrow: "Not saved",
    newerTitle: "There is a newer version",
    newerBody: (time: string): string =>
      `This dashboard was saved somewhere else after you opened it${time && ` (${time})`}. ` +
      "What do you want to do with your changes?",
    brokenBody: (time: string, reason: string): string =>
      `This dashboard was saved somewhere else after you opened it${time && ` (${time})`}. ` +
      `The newer version cannot be opened here: ${reason}`,
    deletedTitle: "This dashboard was deleted",
    deletedBody:
      "It was deleted somewhere else after you opened it. Your version is only in this window now.",
    open: "Open the newer version",
    openHelp: "Your unsaved changes here are lost.",
    copy: "Save mine as a copy",
    copyHelp: "Both versions are kept. You go on in the copy.",
    copyDeletedHelp: "Your version becomes a new dashboard.",
    overwrite: "Overwrite the newer version",
    overwriteHelp:
      "What was saved somewhere else stays in the earlier versions.",
    keepEditing: "Keep editing",
    changedAgain:
      "The dashboard was saved somewhere else once more, so nothing was overwritten.",
    savedAsCopy: (name: string): string => `Saved as “${name}”`,
  },

  delivery: {
    delivered: "The picture is on the display",
    unconfirmed: "Sent. OpenDisplay does not report whether it arrived",
    asksForSources: (names: string): string =>
      `The display asks for sources for: ${names}`,
    replacesNewer: "It then replaces the newer picture on the display",
    reasons: {
      expired: "it did not wake up in time",
      not_delivered: "OpenDisplay could not deliver it",
      replaced: "a newer picture took its place",
      lost: "OpenDisplay no longer has it, for example after a reload",
    },
    own: {
      replaced:
        "Not sent: a newer send of this dashboard has replaced this one",
      waiting: (until: string): string =>
        "The display is asleep. " +
        `The picture is waiting and goes out when it wakes up, by ${until} at the latest`,
      arrived: (time: string): string =>
        `The waiting picture arrived at ${time}`,
      dropped: (why: string): string =>
        `The waiting picture did not reach the display: ${why}`,
      unknown: "OpenDisplay did not report whether the waiting picture arrived",
    },
    other: (name: string) => ({
      replaced: `A newer picture was sent to this display meanwhile: “${name}”`,
      waiting: (until: string): string =>
        `“${name}” is waiting for this display. ` +
        `It goes out when the display wakes up, by ${until} at the latest`,
      arrived: (time: string): string =>
        `“${name}” arrived on this display at ${time}`,
      dropped: (why: string): string =>
        `“${name}” did not reach this display: ${why}`,
      unknown: `OpenDisplay did not report whether “${name}” arrived on this display`,
    }),
    message: {
      replaced: "A newer picture was sent to this display meanwhile: a message",
      waiting: (until: string): string =>
        "A message is waiting for this display. " +
        `It goes out when the display wakes up, by ${until} at the latest`,
      arrived: (time: string): string =>
        `A message arrived on this display at ${time}`,
      dropped: (why: string): string =>
        `A message did not reach this display: ${why}`,
      unknown:
        "OpenDisplay did not report whether a message arrived on this display",
    },
    card: {
      replaced: "A newer picture was sent to this display meanwhile",
      waiting: (until: string): string =>
        "The card with the numbers is waiting for this display. " +
        `It goes out when the display wakes up, by ${until} at the latest`,
      arrived: (time: string): string =>
        `The card with the numbers arrived at ${time}`,
      dropped: (why: string): string =>
        `The card with the numbers did not reach the display: ${why}`,
      unknown:
        "OpenDisplay did not report whether the card with the numbers arrived",
    },
  },

  /** The displays that Studio keeps up to date, in the settings, the editor and the guide. */
  displays: {
    none: "Studio found no display. Add yours in Home Assistant, where displays nearby show up by themselves. It appears here as soon as Home Assistant has reached it once.",
    openIntegrations: "Open integrations",
    /** From one display to the list. */
    back: "All displays",
    /** Asked before input that is not saved goes away. */
    leave: (display: string): string =>
      `Something that you changed for ${display} is not saved. Leave without it?`,
    leaveSaving: "The change is still being saved. Leave anyway?",
    gone: (display: string): string =>
      `${display} is no longer in Home Assistant.`,
    goneUnsaved: (display: string): string =>
      `${display} is no longer in Home Assistant. What you had not saved for it is lost.`,
    lost: (display: string): string =>
      `What you had not saved for ${display} is lost.`,
    loading: "Loading the displays…",
    loadFailed:
      "Home Assistant does not tell Studio about the displays right now. Studio asks again by itself.",
    unreadable:
      "Studio cannot read its file with the settings of the displays, so it keeps none of them up to date and nothing can be changed here. The file is left as it is. Restore opendisplay_studio.schedules from a backup and restart Home Assistant.",
    pausesUnreadable:
      "Studio cannot read its file with the pauses of the displays, so none is paused, and none can be paused or resumed. The file is left as it is. Restore opendisplay_studio.pauses from a backup and restart Home Assistant.",
    damaged:
      "The stored settings of this display cannot be used, so Studio does not keep it up to date. Choose them again.",
    /** In the list. The display itself says which ones and what to do. */
    damagedInList: "Some settings cannot be used",
    unreachable: "Not reachable now",
    power: {
      battery: "Battery",
      external: "Cable",
      unknown: "Power source unknown",
    } satisfies Record<ScheduledDisplay["power"], string>,
    pause: {
      open: "Pause updates",
      withoutEnd: "Until I resume",
      until: (time: string): string => `Paused until ${time}`,
      untilResumed: "Paused until you resume",
      resume: "Resume",
      change: "Change",
      changePause: "Change the pause",
      fromNow: "The time counts from now.",
      effect:
        "The display keeps what it shows. You can still send to it by hand.",
      mayArrive: "A picture that is already on its way may still arrive.",
      limits: "Other apps that use OpenDisplay are not paused.",
      refused: "This pause is not possible. Nothing changed.",
      /** In the editor, after a send by hand. */
      afterSend: (display: string): string =>
        `${display} is paused. ` +
        "This picture stays until the pause ends, or until you send another one.",
      /** In the guide, instead of the promise that updates follow. */
      willKeep: (display: string): string =>
        `${display} is paused. ` +
        "When you send this dashboard, it still goes out and stays until the pause ends. " +
        "Then Studio keeps the display up to date with it.",
      kept: (display: string): string =>
        `${display} is paused. ` +
        "When the pause ends, Studio keeps it up to date with this dashboard. " +
        "You can change that in the settings, under Displays.",
    },
    dashboard: "Usual dashboard",
    choose: "Choose a dashboard",
    noUsual: "No usual dashboard",
    noneFits:
      "No dashboard fits this display yet. Make one for it, set it to Ready and save it.",
    sizeUnknown:
      "Home Assistant has to reach the display first. Studio then knows its size, and which dashboards fit it.",
    draft: (name: string): string => `${name} (draft)`,
    broken: (name: string): string => `${name} (broken)`,
    otherSize: (name: string): string => `${name} (other size)`,
    deleted: "A deleted dashboard",
    automatic: keepUpToDate,
    lastUpdate: "Last update",
    never: "None from Studio yet",
    next: "Next update",
    whenNeeded: (longest: string): string =>
      `When something in the dashboard changes. Longest interval: ${longest}.`,
    whenNeededInTurn: (longest: string): string =>
      "When something in the dashboard changes, or when it is the turn of another one. " +
      `Longest interval: ${longest}.`,
    /** Several dashboards that take turns. */
    list: {
      count: (count: number): string => `List of ${dashboardCount(count)}`,
      stays: "Until a rule moves on",
      /** `time` is empty if nobody knows it. */
      turn: (time: string): string =>
        time ? `Its turn now, until ${time}` : "Its turn now",
      turnOf: (dashboard: string, time: string): string =>
        `Turn: ${dashboard}${time ? ` until ${time}` : ""}`,
      /** At a dashboard without a time, with a way to add what is missing. */
      nothingMovesOn: "Nothing moves on from here yet.",
      addNextRule: "Add a rule for the next dashboard",
      /** What the turns cost a battery. `shown` is the count as it is written. */
      aboutPictures: (count: number, shown: string): string =>
        `Taking turns costs about ${shown} ${count === 1 ? "picture" : "pictures"} a day. ` +
        "With fewer of them, a battery lasts longer.",
      lessThanOne: "Taking turns costs less than one picture a day.",
      goesOn: "The list goes on with the next update.",
      stopped: `The list does not go on by itself while “${keepUpToDate}” is off.`,
      passedOver: "This one is passed over while it cannot be shown.",
      /** The page knows no more about it. */
      unknown: "An unknown dashboard (deleted, broken or new)",
      noneShown: "None of these can be shown.",
      showOne: "Show only one",
      showOneHelp: "The list is kept, and you can use it again.",
      kept: (count: number): string =>
        `This display also has a list of ${dashboardCount(count)}. It is kept.`,
      useAgain: "Use the list again",
      makeNew: "Show several in turn",
      edit: "Edit the list",
      /** What solves that a turn is too short. */
      allowUpdates: (interval: string): string =>
        `Allow updates every ${interval}`,
      showFor: (time: string): string => `Show it for ${time}`,
      showAllFor: (time: string): string => `Show each for at least ${time}`,
      /** Said when somebody chooses a shortest interval that is above the time of a dashboard. */
      shorterTurn: (dashboard: string, time: string, wanted: string): string =>
        `Not changed yet: ${dashboard} is set to ${time}, which is shorter than ${wanted}.`,
      /** Where a list is made and edited. */
      page: {
        help: "Each dashboard is shown for its time, from top to bottom. Then the list begins again.",
        helpStays:
          "Each dashboard is shown for its time, from top to bottom. One without a time stays until a rule moves on.",
        dashboard: (place: number): string => `Dashboard ${place}`,
        time: (dashboard: string): string => `How long: ${dashboard}`,
        unit: (dashboard: string): string => `Unit: ${dashboard}`,
        units: {
          minutes: "minutes",
          hours: "hours",
        } satisfies Record<Exclude<TurnUnit, "stays">, string>,
        up: (dashboard: string): string => `Move up: ${dashboard}`,
        down: (dashboard: string): string => `Move down: ${dashboard}`,
        remove: (dashboard: string): string => `Remove: ${dashboard}`,
        add: "Add a dashboard",
        tooFew: "A list needs at least 2 dashboards.",
        full: "A list can have at most 20 dashboards.",
        tooMany: "A list can have at most 20 dashboards. Remove some of them.",
        wrongAmount: (first: string, last: string): string =>
          `Enter a whole number from ${first} to ${last}.`,
        tooShort: (dashboard: string, time: string, shortest: string): string =>
          `${dashboard}: ${time} is shorter than the shortest interval of this display, ` +
          `${shortest}.`,
        allows: (interval: string): string =>
          `When you save, the shortest interval of this display becomes ${interval}.`,
        missing:
          "This dashboard is not known here. Choose another one, or reload the page.",
        begins:
          "When you save, the display shows this list instead of its usual dashboard.",
        endsRules: "A rule runs now. When you save, all rules that run end.",
        /** At a dashboard without a time. */
        needsRule: "This needs a rule that goes to the next dashboard.",
        addRuleLater:
          "After saving, you can add one on the page of this display.",
        /** Said while the switch is off. */
        needsUpdates:
          `The list does not go on by itself while “${keepUpToDate}” is off. ` +
          "The switch is on the page of this display.",
        changed:
          "This was changed elsewhere meanwhile. If you save, your list takes its place.",
        /** The backend refused one of several that are new. `text` says why. */
        oneRefused: (text: string): string =>
          `One of the dashboards that you added cannot be used. ${text}`,
        notConnected:
          "Home Assistant does not answer now, so the list cannot be saved. What you entered stays here.",
      },
    },
    more: "More",
    shortest: "Shortest interval",
    longest: "Longest interval",
    byDefault: (duration: string): string => `Default (${duration})`,
    intervalHelp:
      "Studio waits at least the shortest interval between two updates. After the longest one it checks the dashboard even if nothing seems to have changed. The same picture is not sent again.",
    batteryWarning: (sparing: string): string =>
      `A shortest interval below ${sparing} empties the battery sooner.`,
    maybeBatteryWarning: (sparing: string): string =>
      "Home Assistant does not know how this display gets its power. " +
      `A shortest interval below ${sparing} empties a battery sooner.`,
    battery: {
      low: (level: number | null): string =>
        level === null ? "Battery low" : `Battery low (${level} %)`,
      markLabel: "Show when the battery is low",
      markHelp:
        "A small battery in the top right corner of the picture, from 15 % down until it has 20 % again.",
    },
    /** The backend counts all of them as damaged if one is. */
    pictureSettingsDamaged: ({
      isLoaded,
      battery,
    }: Pick<ScheduledDisplay, "isLoaded" | "battery">): string => {
      const problem =
        "Studio cannot use all of the stored settings for the pictures of this display, so it keeps nothing free for the frame until you save them again.";
      const pixels = isLoaded
        ? "Open More, check the pixels that the frame hides"
        : "Once Home Assistant reaches the display, open More, check the pixels that the frame hides";
      const mark = battery ? " and whether a low battery is shown" : "";
      return `${problem} ${pixels}${mark}, and save.`;
    },
    margins: {
      title: "Hidden by the frame",
      how: "Enter how many pixels the frame covers at each edge. Turn the drawing with the arrows until it hangs like your display.",
      effect:
        "Dashboards on this display become a little smaller, so that nothing is hidden.",
      noAnswer:
        "No answer came, so Studio does not know whether this was saved. If it was, this message disappears once Home Assistant is back. If it stays, save again.",
      unreachable:
        "Home Assistant has to reach the display before you can change this.",
      top: "Top",
      right: "Right",
      bottom: "Bottom",
      left: "Left",
      tooWide: (most: number): string =>
        `Left and right can be at most ${most} pixels together.`,
      tooHigh: (most: number): string =>
        `Top and bottom can be at most ${most} pixels together.`,
      refused: "These pixels do not fit the display. Nothing changed.",
    },
    testPictures: {
      title: "Test pictures",
      name: "Test picture",
      intro:
        "See what this display can show. Nothing is sent until you press the button.",
      kinds: {
        colors: "Colors",
        shades: "Shades",
        text: "Text",
        edges: "Edges",
      } satisfies Record<TestPictureKind, string>,
      help: {
        colors: "Every color of this display, each as a full area.",
        shades: "From black to white. This is how photos look here.",
        text: "Look for the smallest size that you can read from your usual place.",
        edges:
          "At each edge, look for the smallest number whose line you can see. Enter it under “Hidden by the frame”.",
      } satisfies Record<TestPictureKind, string>,
      besideFrame: "Beside the frame",
      besideFrameHelp: "You should see the outer line on all four sides.",
      picture: (kind: string): string => `Test picture: ${kind}`,
      replaces: "It replaces the picture on the display until the next update.",
      send: (display: string): string => `Send to ${display}`,
      sent: "Sent. A display that is asleep can take some minutes.",
    },
    quietHours: "Quiet hours",
    quietFrom: "From",
    quietTo: "To",
    quietHelp:
      "Studio does not refresh the content then. Rules and turns go on. What you or an automation send still goes out.",
    quietSame: "Choose an end that differs from the start.",
    studioOnly: "Studio only",
    studioOnlyHelp:
      "These limits hold only for Studio. Other apps and automations that send a picture with OpenDisplay are not held back. Studio sends over their picture after the longest interval at the latest, unless the display is paused.",
    waiting: {
      other: (name: string): string => `“${name}” is waiting for this display.`,
      at: (time: string): string => `About ${time}.`,
      minimum_interval: (shortest: string): string =>
        `The display was updated a short time ago. Shortest interval: ${shortest}.`,
      uploading: "Another picture is on its way to the display.",
      queued_picture:
        "The display is asleep, and a picture that was sent before waits for it. That one goes first.",
      automation: "A picture that an automation asked for goes first.",
      quiet_hours: "The display has quiet hours now.",
      paused: "After the pause.",
      other_display: "Studio is updating another display first.",
      retry: "The last try did not work. Studio tries again.",
      starting:
        "Home Assistant has just started. Studio waits until everything is there.",
      display_unavailable:
        "Home Assistant cannot reach the display. Studio goes on when it is back.",
      display_size:
        "The dashboard does not fit any more: the display was turned or has another size. Change the dashboard, or choose another one.",
      dashboard_missing:
        "The dashboard was deleted. The display keeps its picture until you choose another one.",
      dashboard_draft:
        "The dashboard is a draft. Set it to Ready and save it, and Studio goes on.",
      dashboard_broken:
        "The dashboard is broken. The list of dashboards says what is wrong with it.",
      unknown: "An update is waiting.",
    } satisfies Record<WaitingReason | "other" | "at" | "unknown", unknown>,
    failures: {
      display_unknown: "OpenDisplay does not know this display any more.",
      display_unavailable:
        "Home Assistant cannot reach the display now, so Studio cannot tell whether the dashboard fits. Try again when it is back.",
      display_size:
        "The dashboard has another size than the display. Choose one that was made for it.",
      dashboard_unknown: "This dashboard was deleted.",
      dashboard_draft: "This dashboard is a draft. Set it to Ready first.",
      dashboard_broken: "This dashboard is broken and cannot be shown.",
      invalid_schedule: "These settings do not fit together. Nothing changed.",
      turn_too_short:
        "One of these dashboards would be over before the display may be updated again. Choose a longer time for it, or a shorter interval for the display.",
      save_unconfirmed:
        "Studio could not check that this was saved. Reload the page to see what is stored.",
    } satisfies Record<ScheduleErrorCode, string>,
    /** What changes until midnight, as far as that is known. */
    coming: {
      title: "Later today",
      /** In the list of displays. */
      next: (change: string): string => `Next: ${change}`,
      about: (time: string): string => `about ${time}`,
      probably: (what: string): string => `probably ${what}`,
      backTo: (dashboard: string): string => `back to ${dashboard}`,
      byRule: (rule: string): string => `(rule ${rule})`,
      afterPause: "(after the pause)",
      pauseEnds: "the pause ends",
      /** `time` is empty at midnight. */
      inTurn: (time: string): string =>
        time ? `in turn until ${time}` : "in turn for the rest of the day",
      afterThat: (what: string): string => `· after that, ${what}`,
      nothing: "Nothing more today.",
      untilResumed: "Nothing until you resume.",
      othersNotListed: "Rules that wait for something else are not listed.",
      mayBeMore: "There may be more today.",
    },
    /** A short message in the place of a dashboard. */
    message: {
      name: "A message",
      isShown: (time: string): string => `A message is shown until ${time}.`,
      isWaiting: "A message is waiting for this display.",
      backTo: "back to the message",
      inPause:
        "The display is paused, so what it shows changes only after the pause.",
      chooseUsual: "Choose a usual dashboard to end the message.",
      usualNotShown:
        "The usual dashboard cannot be shown now. Choose another one above to end the message.",
      endsWithSave:
        "When you save, the message ends, and all rules that run end too.",
    },
    /** What a display shows when something happens. */
    rules: {
      title: "Rules",
      unnamed: "Unnamed rule",
      showsFor: (dashboard: string, duration: string): string =>
        `Shows ${dashboard} for ${duration}`,
      showsUntil: (dashboard: string, time: string): string =>
        `Shows ${dashboard} until ${time}`,
      shows: (dashboard: string): string =>
        `Shows ${dashboard} until something else changes it`,
      usualFor: (duration: string): string =>
        `Goes back to the usual dashboard for ${duration}`,
      usualUntil: (time: string): string =>
        `Goes back to the usual dashboard until ${time}`,
      usual: "Goes back to the usual dashboard",
      moves: {
        next: "Goes to the next dashboard",
        previous: "Goes to the previous dashboard",
      },
      otherShow: "Changes what the display shows",
      /** Both stand in the place of a name in a sentence. */
      deletedDashboard: "a deleted dashboard",
      someDashboard: "a dashboard",
      runningUntil: (dashboard: string, time: string): string =>
        `${dashboard} until ${time}`,
      runningDashboard: "A dashboard",
      /** `dashboard` is empty if its name is not known, and `time` if the rule has no end. */
      runs: (dashboard: string, time: string): string => {
        const rule = dashboard ? `A rule for “${dashboard}”` : "A rule";
        return `${rule} runs ${time ? `until ${time}` : "now"}.`;
      },
      /** `starts` are times, names of buttons and `otherStart`. */
      startedBy: (starts: string): string => `Started by: ${starts}`,
      otherStart: "something in Home Assistant",
      runsNow: "Runs now",
      showUsual: "Show the usual dashboard",
      /** Instead of that button. */
      chooseUsual: "Choose a usual dashboard to end this rule.",
      usualNotShown:
        "The usual dashboard cannot be shown now. Choose another one above to end this rule.",
      /** Only for somebody whose clock shows another time. */
      serverTimes: "These times are those of Home Assistant.",
      inPause:
        "The display is paused, so a rule changes what it shows only after the pause.",
      add: "Add a rule",
      /** While there is no rule. */
      example:
        "A rule shows another dashboard when something happens. For example: show Morning from 6:00 to 9:00, or Laundry for 10 minutes when the washing machine has finished.",
      edit: "Edit",
      remove: "Delete",
      removeTitle: "Delete this rule?",
      removeBody: (rule: string): string =>
        `“${rule}” will no longer change what the display shows. This action cannot be undone.`,
      removeConfirm: "Delete rule",
      about: (rule: string, text: string): string => `Rule “${rule}”: ${text}`,
      damaged:
        "Studio cannot use this rule, so it does nothing. It can only be deleted.",
      /** `words` is what Home Assistant says about it. */
      triggerRefused: (words?: string): string => {
        const text =
          "Home Assistant does not accept something that starts this rule, so that does not start it. Choose it again.";
        return words ? `${text} Home Assistant says: “${words}”` : text;
      },
      /** `time` is empty if nobody knows it. */
      tooOften: (time: string): string => {
        const end = time ? `until ${time}` : "for now";
        return `Ignored ${end}, because it wanted to change the display 12 times in an hour.`;
      },
      unknownProblem:
        "This rule has a problem that this page does not know. Reload the page.",
      problems: {
        no_normal_dashboard:
          "This display has no usual dashboard to go back to. Choose one above.",
        no_list:
          "This display uses no list of dashboards, so there is no next or previous one.",
        trigger_missing:
          "Something that starts this rule is no longer in Home Assistant, or is disabled there. Add or enable it again, or choose something else that starts the rule.",
        dashboard_unknown:
          "The dashboard was deleted, so this rule has no dashboard to show. Choose another one for it.",
        dashboard_draft:
          "The dashboard is a draft. Set it to Ready and save it, and the rule works.",
        dashboard_broken:
          "The dashboard is broken. The list of dashboards says what is wrong with it.",
        display_size:
          "The dashboard has another size than the display. Change the dashboard, or choose another one for this rule.",
      } satisfies Record<
        Exclude<RuleProblem, "invalid_trigger" | "too_often">,
        string
      >,
      /** The other refusals are those of the settings of a display. */
      failures: {
        no_normal_dashboard:
          "This display has no usual dashboard yet. Choose one first.",
        invalid_rule: "Studio cannot store this rule. Nothing changed.",
        invalid_trigger:
          "Home Assistant does not accept what starts this rule. Nothing changed.",
        rule_changed:
          "This rule was changed meanwhile, so nothing was saved. Edit it again.",
        rule_unknown: "This rule was already deleted.",
        too_many_rules:
          "A display can have at most 20 rules. Delete one of them first.",
      } satisfies Record<Exclude<RuleErrorCode, ScheduleErrorCode>, string>,
      /** Where one rule is edited. */
      page: {
        title: "Edit rule",
        titleNew: "New rule",
        starts: "What starts it",
        startsHelp:
          "For example a time of the day, or a door that opens. Home Assistant calls this a trigger. If you choose more than one, each of them starts the rule.",
        atTime: "At a time",
        onButton: "A button on this display",
        whichButton: "Which button?",
        onArea: "A touch area",
        bySwipe: "A swipe",
        startAdded: (name: string): string =>
          `“${name}” starts this rule. You can change it below.`,
        loadingPicker: "Loading what can start a rule…",
        pickerMissing:
          "The list of what can start a rule did not load from Home Assistant. Wait a little, or reload the page. You can still change and save the rest of a rule that you have already.",
        startMissing: "Choose at least one thing that starts the rule.",
        startsOff:
          "Everything that starts this rule is turned off. Turn something on again, or add something else.",
        tooManyStarts: (most: number): string =>
          `A rule can have at most ${most} things that start it. Remove some of them.`,
        startTooLong:
          "What starts this rule is too long to be stored (more than 16 KB). Make it shorter.",
        /** `words` is what Home Assistant says about it. */
        startRefused: (words: string): string =>
          "Nothing was saved, because Home Assistant does not accept this. Check that everything is " +
          `filled in. The message is: “${words}”`,
        startReplaced:
          "What starts this rule was changed elsewhere. If you save, what you have here replaces it. If you leave without saving, it stays.",
        startUnread:
          "Home Assistant cannot read the YAML that you typed here, so the rule cannot be saved. Correct it first.",
        /** From the rule to its display. */
        back: (display: string): string => `Back to ${display}`,
        shows: "What it shows",
        usual: "The usual dashboard",
        moves: {
          next: "The next dashboard of the list",
          previous: "The previous dashboard of the list",
        } satisfies Record<Move, string>,
        movesHelp: "When this rule starts, all rules that run end.",
        name: "Name",
        nameMissing: "Enter a name for the rule.",
        howLong: "How long",
        ends: {
          stays: "Until something else changes it",
          for: "For some minutes",
          until: "Until a time",
        } satisfies Record<EndKind, string>,
        minutes: "Minutes",
        minutesWrong: (first: number, last: number): string =>
          `Enter whole minutes, from ${first} to ${last} (7 days).`,
        time: "Time",
        timeMissing: "Enter a time.",
        countsFromStart:
          "The minutes count from when the rule starts, even if the picture reaches the display later.",
        runsNow:
          "This rule runs now. When you save, it goes on with the new end, counted from when it started. If that is over already, the rule ends at once.",
        startsNow:
          "If its start time has passed and its end is still to come, the rule starts as soon as you save, unless it runs already.",
        mayRun:
          "If this rule runs behind the one that is shown, its new end also counts from when it started.",
        atOnce: "Show at once",
        atOnceHelp:
          "The rule then does not wait for the shortest interval between two updates. A button of the display never waits for that either. Only a pause holds both back.",
        hasEndNow: "This rule has an end now, so it is shown at once anyway.",
        onBattery:
          "A rule that starts often and shows its dashboard at once empties the battery sooner.",
        maybeOnBattery:
          "Home Assistant does not know how this display gets its power. A rule that starts often and shows its dashboard at once empties a battery sooner.",
        changed:
          "This rule was changed meanwhile. If you save, what you chose here counts.",
        changedMeanwhile:
          "This rule was changed meanwhile, so nothing was saved yet. What you chose here is still there. Look at the rule and save again: then it counts.",
        storedNow: (value: string): string => `Stored now: ${value}`,
        endLost:
          "This rule was changed meanwhile, and now it cannot have an end. The end you chose is not saved.",
        deleted:
          "This rule was deleted meanwhile. What you chose here is still there, and you can save it as a new rule.",
        saveAsNew: "Save as a new rule",
        noAnswer:
          "No answer came, so Studio does not know whether this was saved. If it was, this page closes once Home Assistant is back. If it stays open, save again.",
      },
    },
    /** What a display shows by itself goes to another one, after a look at what changes. */
    copy: {
      open: "Copy to another display",
      choose: (source: string): string =>
        `Which display gets the schedule of ${source}? That is its usual dashboard or list, ` +
        "how often it is updated, its quiet hours and its rules.",
      otherSize: "It has another size, so these dashboards do not fit.",
      to: (target: string): string => `Copy to ${target}`,
      loading: "Looking at what changes…",
      now: "Now",
      after: "After copying",
      on: "On",
      off: "Off",
      none: "None",
      notInUse: "not in use now",
      /** After a rule or a turn that otherwise reads as it does now. */
      differs: "differs in details",
      otherOrder: "in another order",
      inList: (dashboard: string, place: number): string =>
        `${dashboard}, number ${place} in the list`,
      sizes: (picture: string, display: string): string =>
        `${picture} instead of ${display}`,
      refused: (target: string): string =>
        `Nothing can be copied to ${target} yet:`,
      ready: (target: string): string =>
        `You can copy now. This would change on ${target}:`,
      notes: {
        target_damaged: "The settings that the display has now cannot be used.",
        turns_left_out: "Damaged entries of the list are left out",
        rule_left_out: "Studio cannot use this rule, so it is left out.",
        longest_raised: (from: string, to: string): string =>
          `In the copy, the longest interval becomes ${to} instead of ${from}, ` +
          "because it cannot be below the shortest one.",
        button_replaced: (from: string, to: string): string =>
          `${to} starts it, not ${from}.`,
        source_named: (source: string): string =>
          `What starts it still belongs to ${source}. Check that after copying.`,
      },
      changed:
        "Something was changed meanwhile. Nothing has been copied, so look at this again.",
      unsure: "Studio does not know whether the schedule was copied.",
      same: (target: string): string =>
        `Copying would change nothing on ${target}.`,
      confirm: (target: string): string => `Replace the schedule of ${target}`,
      done: (source: string, target: string): string =>
        `${target} has the schedule of ${source} now. You can change each on its own.`,
    },
    /** The picture of one of the last sends. */
    sentPicture: {
      show: "Show the picture",
      of: (time: string, display: string): string =>
        `Picture of ${time} for ${display}`,
      picture: "The picture as it was sent",
      loading: "Loading the picture…",
      loadFailed: "The picture could not be loaded.",
      tryAgain: "Try again",
      resend: "Send again",
      exact: (display: string, time: string): string =>
        `${display} gets exactly this picture, with the data of ${time}.`,
      returns: (name: string): string =>
        `“${name}” returns with the next update.`,
      unreachable:
        "Home Assistant has to reach the display before you can send to it.",
      gone: "The picture is no longer there.",
      noRoom:
        "The picture is no longer there. Studio keeps only the latest ones.",
      restarted:
        "The picture is no longer there. Studio keeps pictures only until Home Assistant restarts.",
      /** Below the last sends, once for all of them. */
      older: {
        noRoom:
          "Older pictures are no longer there. Studio keeps only the latest ones.",
        restarted:
          "Older pictures are no longer there. Studio keeps pictures only until Home Assistant restarts.",
        noRoomOrRestarted:
          "Older pictures are no longer there. Studio keeps only the latest ones, and only until Home Assistant restarts.",
      },
      changed:
        "This send was tried again meanwhile and has a newer picture now. Look at it before you send it.",
      /** In the page, once the dialog is closed. */
      notSent:
        "Nothing was sent. This send was tried again meanwhile and has a newer picture now.",
      about: (picture: string, text: string): string => `${picture}: ${text}`,
      showNewer: "Show the newer picture",
      noAnswer:
        "No answer came, so Studio does not know whether the picture was sent. The last sends show it once Home Assistant is back.",
      failed: "The picture could not be sent.",
    },
    /** The list of the last sends of a display. */
    sends: {
      title: "Last sends",
      loading: "Loading the last sends…",
      none: "Studio has sent nothing to this display yet",
      loadFailed:
        "Home Assistant does not tell Studio about the last sends right now. Studio asks again by itself.",
      showAll: (count: number): string => `Show all ${count}`,
      showFewer: "Show fewer",
      card: "The card with the numbers",
      because: (text: string, why: string): string => `${text} because ${why}`,
      sending: "Being sent",
      updated: "Updated",
      sent: "Sent",
      asleep: "The display is asleep and gets it when it wakes up",
      unconfirmed: "OpenDisplay does not report whether it arrived",
      notSent: (why: string): string => `Not sent: ${why}`,
      samePicture: "the picture is the same",
      alreadyWaiting: "the same picture was already waiting for the display",
      paused: "the display is paused",
      dropped: (why: string): string => `Did not reach the display: ${why}`,
      failed: (why: string): string => `Failed: ${why}`,
      stopped: "Stopped before it was sent",
      stoppedBy: (why: string): string => `Stopped before it was sent: ${why}`,
      unknownResult: "Studio does not know what became of it",
      unknownReason: "Studio does not know why",
      saidWords: (words: string): string => `OpenDisplay says “${words}”`,
      tried: "Tried",
      waited: (since: string): string => `Waited since ${since}`,
      often: (count: number, since: string): string =>
        `${count} times since ${since}`,
      lastBecause: (often: string, why: string): string =>
        `${often}, last because ${why}`,
      entityChanged: (name: string): string => `${name} changed`,
      anEntityChanged: "an entity changed",
      ruleStarted: (name: string): string => `the rule “${name}” started`,
      ruleEnded: (name: string): string => `the rule “${name}” was over`,
      ruleWentOn: (name: string): string =>
        `the rule “${name}” went to the next dashboard`,
      ruleWentBack: (name: string): string =>
        `the rule “${name}” went to the previous dashboard`,
      /** `time` is empty if nobody knows it. */
      resent: (time: string): string =>
        time
          ? `somebody sent the picture of ${time} again`
          : "somebody sent an earlier picture again",
      causes: {
        person: "somebody asked for it",
        orientation_card:
          "somebody wanted to know which way up the display hangs",
        calibration_picture: "somebody wanted to see a test picture",
        automation: "an automation asked for it",
        content_time: "something in it depends on the time",
        longest_interval: "the longest interval was over",
        saved: "the dashboard was saved",
        reloaded: "the widgets were loaded again",
        battery_mark: "the mark for a low battery was turned on or off",
        start: "Studio had just started or found the display",
        chosen: `this dashboard was chosen or “${keepUpToDate}” was turned on`,
        returned: "the display showed another picture before",
        turn: "it was its turn in the list of the display",
        next: "a rule went to the next dashboard",
        previous: "a rule went to the previous dashboard",
        retry: "the last try did not work",
        margins: "the margins of the display were changed",
        rule: "a rule started",
        rule_ended: "what it showed for a while was over",
        message: "an automation showed a message",
      } satisfies Record<Exclude<SendCause, "entity" | "resent">, string>,
      failures: {
        dashboard_broken: "the dashboard is broken",
        dashboard_draft: "the dashboard is a draft",
        dashboard_unknown: "the dashboard was deleted",
        display_changed: "the display needs a picture of another size now",
        display_failed: "OpenDisplay could not send the picture",
        display_size: "the dashboard has another size than the display",
        display_unavailable: "Home Assistant could not reach the display",
        home_assistant_stopped: "Home Assistant was stopped",
        not_loaded: "Studio was turned off",
        picture_not_read: "OpenDisplay could not read the picture",
        render_failed: "Studio could not draw the picture",
        upload_failed:
          "the picture could not be sent. The log of Home Assistant says why",
        upload_stopped: "OpenDisplay was turned off or loaded again meanwhile",
      } satisfies Record<SendFailure, string>,
    },
    /** What needs attention, and the condition of a display. */
    health: {
      title: "Condition",
      needAttention: (count: number): string =>
        count === 1 ? "1 needs attention" : `${count} need attention`,
      failed: "The last update failed",
      lastSent: (time: string): string => `Last sent: ${time} (not confirmed)`,
      noPicture: "There is no picture of it.",
      /** The time stands in brackets, because it can have a day. */
      changedByOthers: (time: string): string =>
        `Something else sent to this display since (${time}), so it may show another picture now.`,
      neverReached: (names: string): string =>
        `Set up, but never reached: ${names}`,
      unknown: "Unknown",
      bluetooth: "Bluetooth",
      reachable: "Reachable",
      unreachable: "Not reachable by Bluetooth",
      signal: "Signal",
      lastContact: "Last heard by Bluetooth",
      firmware: "Firmware",
      colors: "Colors",
      has: "What it has",
      noParts: "No buttons or other extras",
      unknownParts: (names: string): string => `Unknown: ${names}`,
      parts: {
        /** `count` is null if nobody knows it. */
        buttons: (count: number | null): string => {
          if (count === null) return "buttons";
          return `${count} ${count === 1 ? "button" : "buttons"}`;
        },
        touch: "touch",
        light: "light",
        buzzer: "buzzer",
        nfc: "NFC",
        wifi: "Wi-Fi",
        climate: "temperature or humidity sensor",
      },
    },
    changeFailed: "Could not change the settings of the display",
    noAnswer:
      "No answer came, so Studio does not know whether this was saved. Once Home Assistant is back, what is stored shows in the settings, under Displays.",
    noAnswerHere:
      "No answer came, so Studio does not know whether this was saved. What is stored shows here once Home Assistant is back.",
    about: (display: string, text: string): string =>
      `Settings of ${display}: ${text}`,
    /** After a send from the editor. */
    offer: {
      replaces: (display: string, name: string): string =>
        `The usual dashboard of ${display} is “${name}”. The button puts this one in its place.`,
      keep: (display: string): string =>
        `Keep ${display} up to date with this dashboard`,
      replacesList: (display: string, count: number): string =>
        `${display} uses a list of ${dashboardCount(count)}. ` +
        "The button puts this one in its place. The list is kept.",
      keepInTurn: (display: string): string => `Keep ${display} up to date`,
      keepSeveral: "Keep these displays up to date with this dashboard",
      ask: "Studio can send this dashboard again whenever something in it changes.",
      returns: (display: string, name: string): string =>
        `${display} is kept up to date with “${name}”, which returns at the next update.`,
      kept: (display: string): string =>
        `Studio now keeps ${display} up to date with this dashboard. ` +
        "You can change that in the settings, under Displays.",
    },
    /** In the last step of the guide. */
    guide: {
      willKeep: (display: string): string =>
        `When you send it, Studio also keeps ${display} up to date with it: ` +
        "it sends the dashboard again when something in it changes.",
      replaces: (display: string, name: string): string =>
        `The usual dashboard of ${display} is “${name}”. This one takes its place.`,
      replacesList: (display: string, count: number): string =>
        `${display} uses a list of ${dashboardCount(count)}. ` +
        "This one takes its place. The list is kept.",
      mayReplace: (display: string): string =>
        `If ${display} has another usual dashboard or a list of dashboards, ` +
        "this one takes its place. A list is kept.",
      kept: (display: string): string =>
        `Studio keeps ${display} up to date with this dashboard. ` +
        "You can change that in the settings, under Displays.",
      notKept: (display: string, reason: string): string =>
        `Studio does not keep ${display} up to date with this dashboard yet. ${reason}`,
    },
  },

  /** What AI assistants propose, for the user to review. */
  proposals: {
    listTitle: "Proposals of AI assistants",
    review: "Review",
    hint: "An AI assistant proposes changes to this dashboard.",
    somethingChanged: "Something changed. Check the proposal again.",
    gone: "This proposal does not wait any more.",
    loadFailed: "Could not load the proposal",
    discardFailed: "Could not discard the proposal",
    title: "Proposal of an AI assistant",
    changesTo: (name: string): string => `Changes to “${name}”`,
    newOne: (name: string): string => `New dashboard “${name}”`,
    note: "The assistant says:",
    loading: "Loading the proposal…",
    current: "Now",
    asRead: "When the assistant read it",
    proposed: "Proposed",
    withoutWeb:
      "The proposed picture leaves out pictures from the internet until you allow them.",
    listLabel: "Changes",
    nothingNew: "Your dashboard already has all of this.",
    doesNotFit:
      "This no longer fits your dashboard. You can open it as a separate Draft.",
    notSaved:
      "Applying does not save. Displays keep their picture until you save.",
    draftIsSaved: "A Draft is saved at once. It is on no display yet.",
    discard: "Discard",
    separate: "Open as separate Draft",
    draft: "Open as Draft",
    quoted: (text: string): string => `“${text}”`,
    /** The setting of an element, or what happened to it. */
    of: (element: string, setting: string): string => `${element}, ${setting}`,
    now: (setting: string, after: string, before: string): string =>
      `${setting}: ${after} (before: ${before})`,
    changed: (setting: string): string => `${setting}: changed`,
    template: (setting: string): string => `${setting} (template)`,
    added: (element: string): string => `Added: ${element}`,
    removed: (element: string): string => `Removed: ${element}`,
    reordered: "new place in the order",
    isIn: "Container",
    otherContainer: (name: string): string =>
      `moved to another container named ${name}`,
    noContainer: "none",
    yes: "yes",
    no: "no",
    notSet: "not set",
    settings: {
      name: "Name",
      locked: "Locked",
      hidden: "Hidden",
      region: "Region",
    },
    more: (count: number): string => `and ${count} more`,
    failed: {
      title: "Some of it is not possible any more",
      help: "Your dashboard has changed since the assistant read it. Changes to these elements are left out:",
    },
  },

  /** The question before changes of an AI assistant go into a Ready dashboard. */
  assistantSave: {
    title: "Save the changes of the AI assistant?",
    shown:
      "This dashboard is Ready. The Media Source changes, and so do these displays when they next show the dashboard:",
    notShown:
      "This dashboard is Ready. The Media Source changes. No display shows the dashboard by itself.",
    unknown:
      "This dashboard is Ready. The Media Source changes. Studio could not find out which displays show the dashboard by themselves.",
    usual: "usual dashboard",
    inList: "in the list",
    rule: (name: string): string => `rule “${name}”`,
  },

  versions: {
    title: "Earlier versions",
    assistantChanges: "With changes of an AI assistant.",
    hint: "Studio keeps the last 10 saved versions. Going back is saved as a new version, so nothing is lost. The pictures use the data of right now, not of back then.",
    current: (time: string): string => `The version in use was saved ${time}.`,
    list: "Earlier versions, newest first",
    empty:
      "There are no earlier versions yet. Studio keeps one each time you save a change.",
    loading: "Loading the versions…",
    loadFailed: "Could not load the earlier versions",
    unreadable:
      "The earlier versions cannot be read. The dashboard itself is not affected.",
    drawing: "Drawing…",
    picture: (time: string): string => `Picture of the version of ${time}`,
    noPicture: "No picture",
    noTime: "Time unknown",
    broken: "Cannot be used any more:",
    restore: "Go back to this version",
    restoreLabel: (time: string): string =>
      `Go back to this version, saved ${time}`,
    restored: (time: string): string =>
      `The dashboard is now as it was saved ${time}. The version before is at the top of the list.`,
    sameAlready: (time: string): string =>
      `The dashboard already was as it was saved ${time}, so nothing was changed.`,
    restoreFailed: "Could not go back to this version",
    notKept:
      "The version that would be replaced could not be kept as an earlier version, so nothing was changed. The storage of Home Assistant may be full. Its log says more.",
    lost: (names: string[]): string =>
      "Saved, but the version before could not be kept: " +
      `${names.map((name) => `“${name}”`).join(", ")}. ` +
      "There is no way back to what was saved before. The storage of Home Assistant may be full. Its log says more.",
    changedMeanwhile:
      "The dashboard was saved somewhere else in the meantime, so nothing was changed. You see the newest list now. Please choose again.",
    discardChanges:
      "This dashboard is open with changes you have not saved. They are lost if you go back to an earlier version. Go back anyway?",
    close: "Close",
  },

  gallery: {
    title: "Dashboards",
    count: (count: number): string =>
      `${count} ${count === 1 ? "dashboard" : "dashboards"}`,
    newDashboard: "New dashboard",
    importDashboard: "Import",
    importTitle: "Make a new dashboard from a dashboard file",
    settings: "Settings",
    addDashboard: "Add dashboard",
    filters: "Dashboard filters",
    search: "Search dashboards",
    searchPlaceholder: "Search dashboards…",
    sort: "Sort",
    sortDashboards: "Sort dashboards",
    sortUpdated: "Last updated",
    sortName: "Name A–Z",
    savedDashboards: "Saved dashboards",
    noResults: "No dashboards found",
    noResultsHint: "Try a different search.",
    updated: (date: string): string => `Updated ${date}`,
    open: (name: string): string => `Open dashboard ${name}`,
    actionsFor: (name: string): string => `Dashboard actions for ${name}`,
    menuFor: (name: string): string => `Actions for ${name}`,
    renameField: (name: string): string => `Rename dashboard ${name}`,
    menu: {
      rename: "Rename",
      duplicate: "Duplicate",
      copyAsAdvanced: "Copy as Advanced",
      versions: "Earlier versions",
      delete: "Delete",
    },
    broken: {
      status: "Broken",
      count: (count: number): string => `${count} broken`,
      unnamed: "Dashboard without a name",
      open: (name: string): string => `What is wrong with ${name}`,
      hint: "Cannot be opened. Select to see what you can do.",
      title: "This dashboard cannot be opened",
      kept: "It no longer fits your widgets or this version of OpenDisplay Studio. Nothing is lost: it is stored exactly as you saved it, but it cannot be shown, edited, or sent.",
      reason: "What does not fit:",
      recover:
        "If you updated or replaced a widget, put the earlier version back. Then go to Settings, open Widgets, and select Reload widgets. The dashboard comes back on its own.",
      versions: "Or go back to an earlier version that still works:",
      copy: "You can also save an exact copy as a backup or to ask for help, or delete the dashboard. Import cannot read this copy.",
      export: "Export exact copy",
    },
    deleteTitle: "Delete dashboard?",
    deleteBody: "and all of its elements will be permanently removed.",
    deleteWarning:
      "Its earlier versions are deleted too. This action cannot be undone.",
    deleteAction: "Delete dashboard",
    deleting: "Deleting…",
  },

  newDashboard: {
    title: "New dashboard",
    subtitle: "Create a custom OpenDisplay canvas",
    startFrom: "Start from",
    sources: "Dashboard source",
    fromDevice: "From device",
    fromDeviceHint: "Size and colors",
    preset: "Predefined display",
    presetHint: "Pick a known display",
    customSize: "Custom size",
    customSizeHint: "Set size and colors",
    device: "Device",
    display: "Display",
    loadingDevices: "Looking for OpenDisplay devices…",
    noDevices:
      "No OpenDisplay devices found. Set up the OpenDisplay integration, or start from a predefined display.",
    deviceDetails: "Dashboard size and colors",
    colors: "Colors",
    create: "Create dashboard",
    previewLabel: "Display preview",
    turnLeft: "Turn 90° to the left",
    creating: "Creating…",
  },

  /** What a new dashboard begins with: a ready-made one, or nothing. */
  starters: {
    title: "Content",
    empty: "Empty dashboard",
    emptyHint: "Add everything yourself.",
    loading: "Looking for dashboards that fit…",
    nothingFits: "No starter dashboard fits this display.",
    failed:
      "The starter dashboards could not be loaded. You can begin with an empty one.",
    gone: (name: string): string => `“${name}” does not fit this display.`,
    nameHint: (name: string): string =>
      `Leave the name empty to call it “${name}”.`,
    chooseSources: "Choose your sources",
    sourceDoesNotFit:
      "An entity you chose does not fit everything that uses it. Choose another one.",
    sourceNotHere:
      "An entity you chose is no longer in Home Assistant. Choose another one.",
  },

  /** The guided start, and the list while there is no dashboard. */
  guide: {
    emptyTitle: "No dashboards yet",
    emptyHint: "Pick your display, pick what it shows, and send it.",
    start: "Set up your display",
    guideMe: "Guide me",
    step: (step: number, count: number): string => `Step ${step} of ${count}`,
    pickDisplay: "Pick your display",
    pickContent: "Pick what it shows",
    send: "Send it",
    keep: "Save it",
    saved: "Your dashboard is saved",
    notSent: "Saved, but not sent",
    maybeSent: "Saved, and maybe sent",
    maybeSentHint:
      "The dashboard is saved, but no answer came after it was sent. The picture may already be on its way. Look at the display before you send it again.",
    maybeStored: (name: string): string =>
      `No answer came when “${name}” was saved, and nothing was sent. ` +
      "Look for it in the list of dashboards. If it is there, open it to go on. If not, start again.",
    maybeStoredListOld: (name: string): string =>
      `No answer came when “${name}” was saved, and nothing was sent. ` +
      "The list of dashboards could not be loaded either. Reload the page and look there before you start again.",
    notStored: (name: string): string =>
      `“${name}” was not saved. Open the guide to try again.`,
    reason: (reason: string): string => `The reason: ${reason}`,
    noDisplay:
      "Studio found no display. Add yours in Home Assistant, where displays nearby show up by themselves. Then look again.",
    unavailable: (names: string): string =>
      `Home Assistant cannot reach ${names} now. ` +
      "If the display is asleep, wake it and look again. " +
      "If that does not help, see what Home Assistant says about it.",
    openIntegrations: "Open integrations",
    lookAgain: "Look again",
    looking: "Looking…",
    nothingNew: "No new display was found.",
    found: (names: string): string => `Found: ${names}`,
    sizeHint:
      "You can also go on without a display. Pick a size, and choose your display later.",
    contentFor: (display: string): string => `For ${display}`,
    contentHint:
      "The pictures show example data. You choose your own in a moment.",
    goesTo: (device: string): string =>
      `Goes to ${device}. It replaces what is on the display now.`,
    noDestination:
      "It will be saved as a draft. When you have a display, open the dashboard, choose the display in Dashboard settings and press “Send to device”.",
    withoutSource: (names: string): string =>
      `These have no source yet and ask for one on the display: ${names}`,
    drawing: "Drawing your dashboard with your data…",
    storing: "Saving…",
    sending: (device: string): string =>
      `Sending to ${device}. This can take some minutes.`,
    resultOf: (name: string, result: string): string => `“${name}”: ${result}`,
    savedNotSent: (name: string, reason: string): string =>
      `“${name}” is saved, but was not sent: ${reason}`,
    actions: {
      withoutDisplay: "Continue without a display",
      empty: "Start with an empty dashboard",
      chooseSources: "Choose sources",
      keep: "Keep as draft",
      send: (device: string): string => `Send to ${device}`,
      tryAgain: "Try again",
      open: "Open in the editor",
      done: "Done",
    },
  },

  /** The settings of the open dashboard, from its header or from its card. */
  dashboardSettings: {
    title: "Dashboard settings",
    subtitle:
      "Apply changes the dashboard in one step you can undo. Save stores it.",
    display: "Display",
    paddingTooLarge: (largest: number): string =>
      `The outer padding leaves no room on this display. Choose ${largest} pixels or less.`,
  },

  /** Who makes the colors, and how. The names of the methods are those of OpenDisplay. */
  colorSettings: {
    title: "Colors",
    nativeColors: "Use only native colors",
    withNative:
      "Text, icons and lines stay solid. A color that the display lacks becomes a similar one, a gray, or black. Photos and light areas are made of dots.",
    withAny:
      "You can pick any color. Everything the display lacks is made of dots, also text and lines, which can be harder to read.",
    fullColor: {
      noLibrary:
        "This needs OpenDisplay from HACS, version 4.1 or newer. Until then Studio sends full color, and OpenDisplay makes the dots. If you have just updated it, restart Home Assistant.",
      otherSize:
        "This dashboard has another size than its display. OpenDisplay resizes the picture and makes the dots, so the display can look different from the preview.",
      ofDisplay: {
        display_mode:
          'In OpenDisplay this display has a "Display mode" of its own. OpenDisplay makes the colors there, so the display can look different from the preview.',
        unknown_colors:
          "Studio does not know the colors of this display. OpenDisplay makes them, so the display can look different from the preview.",
      } satisfies Record<FullColorReason, string>,
    },
    ditherMode: "How dots are placed",
    ditherModeHelp:
      '"None" uses the nearest color, even in photos. ' +
      "Shades keep their dots only where dithering is off.",
    ditherModes: {
      none: "None",
      burkes: "Burkes",
      ordered: "Ordered",
      floyd_steinberg: "Floyd-Steinberg",
      atkinson: "Atkinson",
      stucki: "Stucki",
      sierra: "Sierra",
      sierra_lite: "Sierra Lite",
      jarvis_judice_ninke: "Jarvis, Judice & Ninke",
      dizzy: "Dizzy",
    } satisfies Record<DitherMode, string>,
  },

  /** Whether an element is made of dots, in its properties. */
  dithering: {
    label: "Dithering",
    choices: { inherit: "Same as what it is in", on: "On", off: "Off" },
    help: {
      on: "Good for photos. Text and lines can be harder to read, unless they have a color of the display.",
      off: "Text, icons and lines stay solid. Light areas can still be made of dots.",
      photoOff:
        "Each point gets the nearest color of the display. Light parts can disappear.",
    },
    now: {
      on: "On now: colors that the display lacks are made of dots.",
      off: "Off now: text, icons and lines stay solid.",
      photoOff:
        "Off now: each point gets the nearest color of the display. Light parts can disappear.",
    },
  },

  /** How OpenDisplay takes the picture. */
  sending: {
    title: "Sending",
    help: "Used when Studio sends the dashboard. An automation that uploads the Media Source has its own settings.",
    byDefault: "Default of OpenDisplay",
    notOffered: (name: string): string =>
      `${name} (not offered by your OpenDisplay)`,
    refreshMode: "Refresh mode",
    refreshModeHelp:
      "Full removes all traces of the old picture. Fast and partial flash less but can leave traces, and not every display supports them.",
    refreshModes: {
      full: "Full",
      fast: "Fast",
      partial: "Partial",
    } satisfies Record<RefreshMode, string>,
  },

  /** What the user has to know before a dashboard gets another display. An import has `colors`. */
  displayReview: {
    title: "On the new display",
    subtitle: "Nothing has changed yet. Check this, then apply or go back.",
    colors: {
      title: "The display lacks these colors",
      help: "Keep or replace each color. A kept one stays stored, but can look different on the display or be hard to see. Colors in templates stay as they are.",
    },
    outside: {
      title: "These elements are cut or no longer visible",
      help: "Studio does not scale or move them. You can do so after you apply.",
      helpWithMoved:
        "Studio scales and moves only the elements in the next list. You can adjust the rest later.",
    },
    cannotTell: {
      title: "Studio cannot tell which elements are cut or no longer visible",
      help: "The preview could not be drawn. Check the edges after you apply.",
    },
    moved: {
      title: "These elements cannot keep their place or size",
      help: "They are too far outside or too large for the new display and get nearer or smaller.",
    },
    back: "Back",
  },

  /** Choosing the display of a dashboard that has one already. */
  displayPicker: {
    missingDevice: "The display it has now, not available",
    otherSize: (device: string): string =>
      `${device} has another size now, so this dashboard no longer fits it.`,
    useSize: (width: number, height: number): string =>
      `Use ${size(width, height)}`,
    misfit: "This dashboard no longer fits its display",
    change: "Change display",
  },

  /** Looking at the open dashboard on another display, which changes nothing. */
  displayTrial: {
    title: "Try on another display",
    hint: "Only a preview. Your dashboard does not change.",
    keep: "To keep a display, choose it in Dashboard settings.",
    drawing: "Drawing…",
    wrongSize: "Enter a width and a height from 64 to 4096 pixels.",
    colors: {
      title: "This display lacks some colors",
      help: "They can look different there.",
    },
    outside: {
      title: "These elements are cut or not visible on this display",
      help: "Studio does not scale or move them.",
      helpWithMoved:
        "Studio scales and moves only the elements in the next list.",
    },
    cannotTell: {
      title: "Studio cannot tell which elements are cut or not visible",
      help: "Look at the edges of the picture.",
    },
    moved: {
      title: "These elements cannot keep their place or size on this display",
      help: "They are too far outside or too large and are shown nearer or smaller.",
    },
  },

  /** Finding out which way up a display hangs, with a card that has a number in each corner. */
  orientation: {
    title: "Which way up the display hangs",
    start: "Find out which way up",
    offer: (device: string): string =>
      `Studio sends a card with a number in each corner to ${device}.`,
    replaces:
      "It replaces the picture on the display and stays there until you send a dashboard.",
    send: "Send card",
    sendAgain: "Send again",
    sending: "Sending…",
    question: "Look at your display. Which number is at the top left?",
    asleep: "A display that is asleep can take some minutes to show the card.",
    answered:
      "The rotation is set. The card stays on the display until you send a dashboard.",
    notAvailable:
      "The display is not available, so Studio cannot send a card to find out which way up it hangs.",
    failed: "Could not send the card to the display",
  },

  /** Why a YAML file cannot be read; the lines are counted from 1. */
  yamlFile: {
    invalid: (line: number): string =>
      `This is not valid YAML. Look at line ${line}.`,
    otherVersion: "The file is not made for YAML 1.2, the version Studio reads",
    severalDocuments:
      "The file has more than one YAML document. Keep one dashboard in a file.",
    tooManyValues: "The file has too many values to be a dashboard",
    templateWithoutQuotes: (line: number): string =>
      `Line ${line} has a template without quotes. Put text with {{ }} or {% %} in quotes.`,
    repeatedKey: (line: number): string =>
      `Line ${line} repeats a name that is already used in the same place`,
    keyIsNotText: (line: number): string =>
      `Line ${line} has a name that is not text. Put it in quotes.`,
    tag: (line: number): string =>
      `Line ${line} has a YAML tag (!), which a dashboard file cannot use`,
    reference: (line: number): string =>
      `Line ${line} has a YAML reference (*). Write out what it stands for.`,
  },

  header: {
    /** The button that shows the display and opens the settings. */
    settings: (display: string): string => `Dashboard settings: ${display}`,
    exportDashboard: "Export",
    exportTitle: "Download this dashboard as a file",
    exportAs: "Export as",
    formats: { json: "JSON file", yaml: "YAML file" },
    importDashboard: "Import",
    importTitle: "Replace the elements with those of a dashboard file",
    studio: "OpenDisplay Studio",
    dashboards: "Dashboards",
    name: "Dashboard name",
    view: "Dashboard view",
    design: "Design",
    yaml: "YAML",
    code: "ODL",
    setDraft: "Set Draft",
    setReady: "Set Ready",
    sendToDevice: "Send to device",
    sendingToDevice: "Sending…",
    help: "Keyboard shortcuts",
  },

  /** Sending the open dashboard to other displays than its own. */
  sendMenu: {
    others: "Send to other displays",
    choose: "Send to…",
    heading: "Send to",
    send: (count: number): string =>
      count > 1 ? `Send to ${count} displays` : "Send",
    sameWayRound:
      "The dashboard is turned the same way for all displays. " +
      "Duplicate it for a display that hangs another way round.",
    otherColors: "These have other colors than the dashboard:",
    otherSizes: "Displays of another size are not listed.",
    unavailable: (names: string): string => `Cannot be reached now: ${names}`,
  },

  /** The bar with tabs that a narrow Studio has in place of its side panels. */
  panels: {
    label: "Panels",
    add: "Add",
    properties: "Properties",
    close: "Close panel",
    height: "Panel height",
    edit: "Edit",
  },

  library: {
    sections: {
      text: "Text",
      shapes: "Shapes",
      media: "Icons & media",
      data: "Data",
      debug: "Tools",
    },
    collapseSection: (name: string): string => `Collapse ${name}`,
    expandSection: (name: string): string => `Expand ${name}`,
    title: "Library",
    heading: "Elements",
    expand: "Expand element catalog",
    collapse: "Collapse element catalog",
    search: "Search widgets and primitives",
    searchPlaceholder: "Search elements…",
    widgets: "Widgets",
    primitives: "Primitives",
    containers: "Containers",
    container: "Container",
    containerHint: "Holds other elements and moves them together.",
    insertFileHint:
      "Adds a group or a container that was exported from a dashboard.",
    noWidgets: "No matching widgets",
    reloadWidgets: "Reload widgets",
    userWidget: "user",
    widgetErrors: (count: number): string =>
      `${count} widget ${count === 1 ? "package" : "packages"} could not be loaded`,
    widgetsReloaded: (loaded: number, failed: number): string =>
      failed === 0
        ? `Widgets reloaded — ${loaded} loaded`
        : `Widgets reloaded — ${loaded} loaded, ${failed} failed`,
    reloadFailed: "Could not reload the widgets",
    reloadHangs: (folder: string, seconds: string, path: string): string =>
      `The package “${folder}” did not finish loading within ${seconds} seconds. ` +
      `No widget was changed. Repair or delete the folder ${path} by hand, then ` +
      "reload the widgets.",
    reloadBusy: (seconds: string): string =>
      `The widgets were not loaded again within ${seconds} seconds. Home Assistant was ` +
      "too busy or its disk too slow. No widget was changed. Try again, or restart " +
      "Home Assistant if this does not help.",
    conversionFailed:
      "Could not bring the widgets to their new version. Nothing is lost: reload the widgets to try again.",
    noMatches: "No matching elements",
    entryHint: (description: string): string =>
      `${description} Click or drag to add.`,
  },

  shortcuts: {
    eyebrow: "Help",
    title: "Keyboard shortcuts",
    open: "Keyboard shortcuts",
    groups: {
      edit: "Edit",
      arrange: "Arrange",
      group: "Groups",
      view: "View",
      history: "History",
    },
  },

  structure: {
    title: "Structure",
    heading: "Elements",
    collapse: "Collapse inspector",
    empty: "Drag widgets or primitives onto the canvas.",
    widget: "Widget",
    reorderTitle: "Reorder layer",
    reorder: (name: string): string => `Reorder ${name}`,
    root: (count: number): string =>
      `Root (${count} ${count === 1 ? "widget" : "widgets"})`,
    rootName: "Root",
    breadcrumb: "Group being edited",
    exit: "Exit",
    container: "Container",
    group: "Group",
    groupBadge: "Group",
    search: "Search layers",
    searchPlaceholder: "Search layers…",
    rename: "Element name",
    position: (name: string, place: number, count: number): string =>
      `${name}: ${place} of ${count}`,
    moveTitle: (name: string): string => `Move ${name}?`,
    moveBody:
      "These settings were made in YAML and have no meaning in the new place. They will be removed.",
    move: "Move",
    pasteTitle: "Paste without these settings?",
    pasteBody:
      "They were made in YAML and have no meaning in the new place. The pasted elements will not have them.",
    moveFailed: "The element could not be moved",
    pictureLate: "The picture is still being drawn. Try again in a moment.",
    pictureMissing:
      "Nobody knows where the elements are until the picture can be drawn again.",
    pasteFailed: "The elements could not be pasted",
    collapseRow: (name: string): string => `Collapse ${name}`,
    expandRow: (name: string): string => `Expand ${name}`,
  },

  /** A group or a container as a file, and that file in another dashboard. */
  templates: {
    title: "Templates",
    unnamed: "Template without a name",
    name: "Name",
    empty:
      "No templates yet. Choose “Save as template…” in the context menu of a group.",
    unreadable:
      "The templates cannot be read. The file is left as it is, so none can be saved " +
      "until it is repaired or restored from a backup.",
    hint: (name: string, size: string): string =>
      `${name}, ${size}. Click or drag to add a copy.`,
    actionsFor: (name: string): string => `Actions for template “${name}”`,
    brokenTile: "Cannot be used",
    brokenHint: (name: string): string =>
      `“${name}” cannot be used. Click to see why.`,
    broken: (name: string, reason: string): string =>
      `The template “${name}” cannot be used: ${reason}. ` +
      "You can export it as a file or delete it in its menu.",
    save: {
      heading: "Save as template",
      body:
        "A copy of the group is kept in the library, for every dashboard. " +
        "Later changes to one do not change the other.",
      confirm: "Save",
    },
    rename: {
      heading: "Rename template",
      body: "Groups that are already on a dashboard keep their name.",
      confirm: "Rename",
    },
    delete: {
      heading: (name: string): string => `Delete template “${name}”?`,
      body: "This cannot be undone. Dashboards that use a copy of it stay as they are.",
      confirm: "Delete",
    },
    saved: (name: string): string => `Template “${name}” saved`,
    alsoSave: "Also save as template",
    alsoFailed: (reason: string): string =>
      `The group was inserted, but it was not saved as a template. ${reason}`,
    placeUnknown:
      "The template was not saved, because Studio could not find out how its container " +
      "arranges the group. Try again in a moment.",
    stopped:
      "The template was not inserted, because you went on with something else. " +
      "You can add it again.",
    failures: {
      gone: "This template no longer exists.",
      nameExists:
        "There is already a template with this name. Choose another one.",
      nameMissing: "Enter a name that is not too long.",
      tooMany: (limit: number): string =>
        `There can be at most ${limit} templates. Delete one first.`,
      tooLarge:
        "This group is too large for a template. You can export it as a file.",
    },
  },

  groupFile: {
    eyebrow: "Insert from file",
    heading: "Insert a group",
    confirm: "Insert",
    adjusted:
      "The group was made for a larger display. It was made smaller or moved so that it fits this one.",
    templated: {
      title: "Driven by an expression",
      help: "The place or size of these elements is driven by an expression and was not made smaller. Check them after you insert the group.",
    },
    minimum: {
      title: "At their smallest size",
      help: "These elements cannot get as small as the rest of the group. Parts of the group may be cut off.",
    },
    stopped:
      "The group was not inserted, because you went on with something else. " +
      "You can choose the file again.",
    exportFailed: (name: string): string => `“${name}” could not be exported`,
    placeUnknown: (name: string): string =>
      `“${name}” was not exported, because Studio could not find out how its container ` +
      "arranges it. Try again in a moment.",
    isDashboard:
      "This file holds a whole dashboard, not a group. " +
      "Use “Import” at the top of the dashboard or in the list of dashboards.",
    isGroup:
      "This file holds a group, not a whole dashboard. Open an Advanced dashboard and use " +
      "“Insert from file…” in the library.",
    notAGroupFile: "This is not the file of a group",
    tooManyElements: (limit: number): string =>
      `The group has too many elements. A dashboard can have at most ${limit}.`,
    tooDeep: (limit: number): string =>
      `The group has too many containers inside each other. At most ${limit} are possible.`,
    invalid: (reason: string): string =>
      `The group in this file cannot be used: ${reason}`,
  },

  conversion: {
    title: (name: string): string => `Convert “${name}” to elements?`,
    becomes: (count: number): string =>
      count === 1
        ? "It becomes a group with one element that you can edit."
        : `It becomes a group of ${count} elements that you can edit one by one.`,
    curve: "The curve becomes many short lines.",
    values: "The values stay as they are now.",
    valuesWithImage:
      "The values stay as they are now. " +
      "Only an image that is loaded from an address can still change.",
    keepsTemplate:
      "Its expression for “Visible” stays, so it can still appear and disappear.",
    keepsCondition:
      "It still depends on the same entity whether it is visible.",
    canUndo: "You can undo this.",
    convert: "Convert",
    preparing: "Preparing the elements…",
    noAnswer: (name: string): string =>
      `No answer came, so “${name}” was not converted. ` +
      "Try again once Home Assistant is back.",
    stopped: (name: string): string =>
      `“${name}” was not converted, because you went on with something else. ` +
      "You can start it again.",
    failed: (name: string): string => `“${name}” could not be converted`,
    changed: (name: string): string =>
      `The dashboard has changed meanwhile, so “${name}” was not converted. ` +
      "Try again.",
    sourcesMissing: (name: string): string =>
      `Choose the sources of “${name}” first. There is nothing to convert yet.`,
    sourcesGone: (name: string, sources: string): string =>
      `“${name}” cannot be converted, because Home Assistant does not have ${sources}. ` +
      "Choose other sources first.",
    oneSourceGone: (name: string): string =>
      `“${name}” cannot be converted, because one of its sources is gone. ` +
      "Choose another one first.",
    nothing: (name: string): string =>
      `“${name}” draws nothing now, so there is nothing to convert.`,
    tooMany: (name: string, count: string, room: string): string =>
      `“${name}” has ${count} elements. This dashboard has room for ${room}.`,
    tooSlow: (name: string, seconds: string): string =>
      `“${name}” was not converted, because it takes more than ${seconds} seconds.`,
    notStorable: (name: string, reason: string): string =>
      `“${name}” cannot be converted. ${reason}`,
    reasons: {
      outOfRange: (
        type: string,
        field: string,
        value: string,
        minimum: string,
        maximum: string
      ): string =>
        `“${field}” of an element of the type “${type}” would be ${value}. ` +
        `It can only be from ${minimum} to ${maximum}.`,
      invalidField: (type: string, field: string): string =>
        `An element of the type “${type}” cannot store its “${field}”.`,
      unknownType: (type: string): string =>
        `There is no element of the type “${type}”.`,
      looksDifferent: "The elements would look different.",
      elementLooksDifferent: (type: string): string =>
        `An element of the type “${type}” would look different.`,
      cannotBeDrawn: (type: string): string =>
        `An element of the type “${type}” cannot be drawn by itself.`,
      liveData: "Its plot would go on with new data.",
      template:
        "Its expression for “Visible” must be a single {{ … }}, because a group can only have that.",
      tooDeep: (most: string): string =>
        `Containers can be at most ${most} deep in each other.`,
      otherLayout:
        "The container around it would then arrange its elements in another way.",
      invalidDashboard: "The dashboard would not be valid with its elements.",
    },
  },

  inspector: {
    batteryMark: (display: string): string =>
      `The battery of ${display || "the display"} is low. Studio adds the mark at the top right. ` +
      "You can turn it off in the settings, under Displays: open the display and then More.",
    advanced: "Advanced",
    reset: "reset",
    resetTitle: (section: string): string => `Reset ${section} to the defaults`,
    resetSlider: (field: string): string => `Set ${field} back to 0`,
    changed: "Changed from the default",
    alignInParent: "Align in Parent",
    expand: "Expand inspector",
    rail: "Layers",
    resize: "Resize inspector",
    dashboard: "Dashboard",
    dashboardHint: "Working area settings",
    workingAreaHelp:
      "Padding defines the editable safe area. Snap aligns movement and resizing to pixel increments.",
    automaticLayout:
      "This element is in an automatic layout. Drag it on the canvas to move it. Change its size in the YAML tab.",
    automaticSelection:
      "An automatic layout is selected. Select one element to change its layout, or use the YAML tab.",
    fullWidth: "Full width",
    fullHeight: "Full height",
    rotation: "Rotation",
    shrink: "Shrink to fit",
    shrinkHelp: "The text gets smaller until it fits into its box.",
    notDrawn: "Possible once the text is in the picture.",
    beforeTurning: "Position and size are those before turning.",
    fullSideHelp:
      "Follows the display when you turn it or choose another one. The outer padding stays free.",
    automaticInGroup:
      "This group cannot be resized, because an automatic layout is in it.",
    unplaced:
      "This element is hidden or has no frame, so you cannot move or resize it on the canvas.",
    layout: "Layout",
    widgetSettings: "Widget settings",
    background: "Background",
    backgroundEnabled: "Background",
    backgroundFill: "Fill",
    backgroundOutline: "Outline",
    backgroundWidth: "Outline width",
    backgroundRadius: "Corner radius",
    kindContainer: "Container",
    kindGroup: "Group",
    groupedChip: "Grouped",
    selectedElements: (count: number): string => `${count} elements`,
    selectionHint:
      "Move, hide, lock or delete them together. Group them to keep them as one.",
    boundingBox: "Bounding box",
    sharedSettings: "Shared settings",
    mixed: "Mixed",
    mixedField: (field: string): string => `${field}: mixed`,
    setTo: (field: string, value: string): string => `Set ${field} to ${value}`,
    lockedElements: (count: number): string =>
      count === 1
        ? "1 element is locked and stays as it is."
        : `${count} elements are locked and stay as they are.`,
    drivenElements: (count: number): string =>
      count === 1
        ? "1 element stays as it is: a template or a rule decides here."
        : `${count} elements stay as they are: a template or a rule decides here.`,
    exampleData: "Example data",
    exampleHint:
      "Example data. Choose your own sources. Until then, the display shows a message.",
    dataSources: "Data sources",
    widgetNotConverted: (type: string): string =>
      `The widget ${type} has a new version. ` +
      "You can change its settings once it is converted.",
    widgetMissing: (type: string): string =>
      `The widget ${type} is not installed. ` +
      "It keeps its settings and draws again once the package returns.",
    appearance: "Appearance",
    diagnostics: "Render diagnostics",
    locked: "Position is locked",
    unlock: "Unlock",
    unlockElement: "Unlock element position",
    kindWidget: "Widget",
    kindPrimitive: "ODL primitive",
    subtitle: (kind: string, locked: boolean): string =>
      `${kind} · ${locked ? "position locked" : "editable"}`,
    metrics: {
      queue: "Queue",
      data: "Data",
      compile: "Compile",
      render: "Render",
      encode: "Encode",
      total: "Total",
    },
  },

  layoutRules: {
    layout: "Layout",
    choices: {
      absolute: "Absolute",
      row: "Row",
      column: "Column",
      grid: "Grid",
      masonry: "Masonry",
    },
    help: {
      absolute: "Every element stays where you put it.",
      row: "Elements side by side, from left to right.",
      column: "Elements below each other, from top to bottom.",
      grid: "Elements in columns, row by row.",
      masonry: "Elements in columns, each where there is room first.",
    },
    refused: (name: string, layout: string): string => {
      const names: Record<string, string> = {
        absolute: "a container",
        row: "a row",
        column: "a column",
        grid: "a grid",
        masonry: "a masonry",
      };
      return `${name} cannot be in ${names[layout] ?? layout}.`;
    },
    refusedBecause: (field: string, label: string): string => {
      if (field === "type") return "Its type needs a fixed place.";
      if (field === "rotation") return "It is rotated.";
      if (field === "visible") {
        return "Its visibility is not a single expression.";
      }
      return `An expression sets its ${label}.`;
    },
    notSingle: (label: string): string =>
      `Its ${label} is not a single expression.`,
    unturnable: (name: string) =>
      `“${name}” cannot be rotated along with what it goes into or comes out of. A debug grid ` +
      "never can, nor can an element with an expression for its position or rotation.",
    rotatedApart:
      "These elements are not all in the same rotated container. Move them one at a time.",
    groupFirst: "Group it first.",
    groupOutside: "Add it outside of the container and group it there first.",
    secondGrid:
      "A dashboard can have only one debug grid, and there would be two. Remove one of them first.",
    lockedContainer: (name: string): string =>
      `${name} is locked. Unlock it to put something into it.`,
    tooDeep: (name: string, levels: number): string =>
      `${name} cannot go there. Containers can be nested at most ${levels} levels deep.`,
    groupTooDeep: (levels: number): string =>
      `These elements cannot be grouped. Containers can be nested at most ${levels} levels deep.`,
    groupTooLarge:
      "These elements lie too far apart. A group can be at most twice as wide and twice as high as the display.",
    groupTooFar:
      "The group would begin too far outside of the display. Move its elements closer first.",
    ungroupedTooFar: (name: string): string =>
      `${name} would be too far outside of the display. ` +
      "Move the group closer to the display, then ungroup it.",
    changeFailed: "The layout could not be changed",
    looksDifferent: (names: string): string =>
      `These elements can look different now: ${names}`,
    gap: "Gap",
    padding: "Padding",
    gaps: "Row and column gaps",
    rowGap: "Row gap",
    columnGap: "Column gap",
    gapUnused:
      "Gap has no effect, because both gaps have a value of their own.",
    horizontal: "Horizontal",
    vertical: "Vertical",
    left: "Left",
    center: "Center",
    right: "Right",
    top: "Top",
    bottom: "Bottom",
    spread: "Spread",
    stretch: "Stretch",
    wrap: "Wrap",
    columns: "Columns",
    fill: "Fill the rest",
    span: "Columns wide",
    rowSpan: "Rows high",
    placedByContainer:
      "The container decides the place. To change the order, drag the element on the canvas or in the structure, or select it on the canvas and press an arrow key.",
    limits: "Smallest and largest size",
    minWidth: "Smallest width",
    maxWidth: "Largest width",
    minHeight: "Smallest height",
    maxHeight: "Largest height",
    auto: "Auto",
    noLimit: "No limit",
    unitOf: (field: string): string => `Unit of ${field.toLowerCase()}`,
    resetSize: (field: string): string =>
      `Reset ${field.toLowerCase()} to Auto`,
    removeLimit: (field: string): string => `Remove ${field.toLowerCase()}`,
    custom: (value: string): string => `Custom: ${value}`,
    replaceColumns: (count: number): string =>
      count === 1 ? "Use 1 column" : `Use ${count} equal columns`,
    replacePadding: (pixels: number): string => `Use ${pixels} px on all sides`,
    fromYaml: "Set in YAML",
    remove: "Remove",
    removeRule: (rule: string): string => `Remove ${rule}`,
    changeTitle: (name: string): string => `Change the layout of ${name}?`,
    changeBody:
      "These settings were made in YAML and have no meaning in the new layout. They will be removed.",
    change: "Change layout",
    discarded: (name: string, rule: string, value: string): string =>
      `${name}: ${rule} ${value}`,
    rules: {
      columns: "Columns",
      rows: "Rows",
      padding: "Padding",
      aspect_ratio: "Aspect ratio",
      grow: "Grow",
      shrink: "Shrink",
      align_self: "Own alignment",
    },
  },

  expression: {
    tooLong: "This is too long for an expression, so nothing has changed.",
    toggleLabel: (field: string): string => `Expression for ${field}`,
    toggleTooltip: "Expression (or type {)",
    placeholder: "{{ states('sensor.example') }}",
    visibleLabel: "Visible",
    alwaysVisible: "Always shown",
    now: (value: string): string => `Now: ${value}`,
    nowShown: "Now: shown",
    nowHidden: "Now: hidden",
    positionLocked: (fields: string): string =>
      `Position is driven by an expression (${fields})`,
    scalingLocked: (names: string): string =>
      `The group cannot be resized: ${names} has a position or size driven by an expression`,
    cornerFields: "Edit corners",
    derivedFields: "Edit position and size",
  },

  /** The columns and rows that elements can snap to instead of the snap size. */
  columnGrid: {
    snapTo: "Snap to",
    toPixels: "Pixels",
    toColumns: "Columns",
    columns: "Columns",
    rows: "Rows",
    margin: "Margin",
    gap: "Gap",
    size: (width: string, height: string): string =>
      `A column is ${width} wide and a row ${height} high.`,
    noRoom:
      "There is no room for these columns and rows. Until there is, elements snap to pixels. Choose fewer, or a smaller margin or gap.",
    help: "The columns lie inside the outer padding. They only help you to place elements; no picture has them. Elements in a container still snap to pixels, by the snap size under Dashboard settings → Advanced display options.",
    snap: (columns: number, rows: number): string =>
      `Snap ${columns} × ${rows}`,
    shownTitle:
      "Always show the columns. Without this they show while you move or resize something.",
  },

  canvas: {
    fillsDisplay:
      "Fills the display. To move or resize it, turn off Full width or Full height.",
    rendering: "Rendering…",
    menuLabel: "Canvas actions",
    hiddenBy: (display: string): string =>
      display ? `Hidden by the frame of ${display}` : "Hidden by the frame",
    enterGroupHint: "Enter / double-click to edit",
    previewAlt: "Authoritative rendered display preview",
    hidden: "Hidden",
    layers: (count: number): string => `${count} layers`,
    padding: (pixels: number): string => `Padding ${pixels}px`,
    snap: (pixels: number): string => `Snap ${pixels}px`,
    arrangeLabel: "Arrange the selection",
    alignToSelection: "Align to the selection",
    alignToParent: "Align to the container or the working area",
    grid: "Grid",
    gridTitle: "Show the dots of the snap grid",
    originalColors: "Show without color handling",
    pan: "Pan",
    panTitle:
      "Pan: the wheel moves the view; Ctrl + wheel zooms. Off: the wheel zooms.",
    addPoint: (name: string, number: number): string =>
      `Add a point to ${name} after point ${number}`,
    pointHandle: (name: string, number: number): string =>
      `Move point ${number} of ${name}`,
    rotateHandle: (name: string): string => `Rotate ${name}`,
    resizeHandle: (name: string, side: string): string =>
      `Resize ${name} from ${side}`,
    sides: {
      nw: "north west",
      n: "north",
      ne: "north east",
      e: "east",
      se: "south east",
      s: "south",
      sw: "south west",
      w: "west",
    },
  },

  /** Parts of a dashboard that can be tapped on the display. */
  touch: {
    title: "Touch",
    area: "Touch area",
    name: "Name",
    help: (limit: number): string =>
      `Home Assistant gets each tap by this name (at most ${limit} characters). ` +
      "Areas with the same name do the same. " +
      "If you rename it, change the name in its rules too. " +
      "This needs a display with touch and OpenDisplay from HACS. " +
      "While it sleeps, the display does not feel a tap.",
    show: "Show touch areas",
    reserved: (name: string): string =>
      `“${name}” has another meaning in Home Assistant. Choose another name.`,
    tooMany: (limit: number): string =>
      `A dashboard can have at most ${limit} touch areas.`,
    areaNamed: (name: string): string => `Touch area ${name}`,
    swipes: {
      swipe_left: "Swipe left",
      swipe_right: "Swipe right",
      swipe_up: "Swipe up",
      swipe_down: "Swipe down",
    },
    makeRule: "Make a rule for it",
    whichDisplay: "For which display?",
    saveFirst:
      "Save the dashboard first. Then you can make a rule for this name.",
    noDisplay: "No matching display has Touch enabled.",
    missing: (name: string): string =>
      `No dashboard for this display has a touch area “${name}”.`,
  },

  zoom: {
    out: "Zoom out",
    in: "Zoom in",
    reset: "Reset",
    fit: "Fit",
    preset: (value: number): string => `${value}×`,
  },

  warnings: {
    contentOverflow: {
      width: (name: string, excess: number): string =>
        `${name}: the content needs ${excess} px more width`,
      height: (name: string, excess: number): string =>
        `${name}: the content needs ${excess} px more height`,
    },
    belowMinimumSize: {
      width: (name: string, required: number, available: number): string =>
        `${name}: the widget needs a width of ${required} px and has ${available} px`,
      height: (name: string, required: number, available: number): string =>
        `${name}: the widget needs a height of ${required} px and has ${available} px`,
    },
    textOverflow: {
      width: (name: string, excess: number): string =>
        `${name}: the text needs ${excess} px more width`,
      height: (name: string, excess: number): string =>
        `${name}: the text needs ${excess} px more height`,
    },
    lowContrast: (name: string): string =>
      `${name}: hard to read on this display. Its color is too close to the one behind it.`,
    lowContrastInside: (name: string): string =>
      `A text or icon in ${name} is hard to read on this display. ` +
      "Its color is too close to the one behind it.",
    invisible: (name: string): string =>
      `${name}: can hardly be seen on this display. ` +
      "It has almost the same color as what is behind it.",
    invisibleInside: (name: string): string =>
      `A text or icon in ${name} can hardly be seen on this display. ` +
      "It has almost the same color as what is behind it.",
    select: "Select",
    selectNamed: (name: string): string => `Select ${name}`,
    withDroppedParts: (text: string): string =>
      `${text}. Some parts are not drawn.`,
    elementsDropped: (name: string): string =>
      `${name}: parts outside the frame are not drawn`,
    frameEmpty: {
      width: (name: string): string =>
        `${name}: its width is 0 px, so it is not drawn`,
      height: (name: string): string =>
        `${name}: its height is 0 px, so it is not drawn`,
    },
    widgetNotInstalled: (name: string, widget: string): string =>
      `${name}: the widget ${widget} is not installed`,
    widgetSlow: (name: string, budget: number): string =>
      `${name}: drawing the widget took longer than ${budget} ms`,
    widgetFailed: (name: string, message: string): string =>
      `${name}: the widget could not be drawn. ${message}`,
    entityMissing: (name: string, entity: string): string =>
      `${name}: Home Assistant has no entity ${entity}`,
    elementFailed: (name: string, message: string): string =>
      `${name}: left out, because it cannot be drawn. ${message}`,
    fontNotInstalled: (
      name: string,
      font: string,
      replacement: string
    ): string =>
      `${name}: the font ${font} is not installed, so ${replacement} is used`,
    sourceFailedWithOldData: (
      source: string,
      message: string,
      age: number
    ): string =>
      `${source}: ${message}, showing data from ${timeAgo(age, "en")}`,
    imageFailed: (url: string, message: string): string =>
      `Image ${url}: ${message}`,
    recorderNotRunning: "History plot: the recorder is not running",
    historyEmpty: (entities: string): string =>
      `History plot: no numeric history for ${entities}`,
    historyFailed: (message: string): string =>
      `History plots are left out: ${message}`,
    unknown: (name: string | undefined, code: string): string =>
      name ? `${name}: unknown hint ${code}` : `Unknown hint ${code}`,
    several: (count: number): string =>
      `${count} hints about this dashboard. The Code view lists them.`,
    count: (count: number): string =>
      count === 1 ? "1 hint" : `${count} hints`,
  },

  code: {
    eyebrow: "Generated output",
    title: "Generated ODL YAML",
    description:
      "Read-only output generated from the current dashboard. Values of entities are those of this moment.",
    copyLabel: "Copy generated ODL YAML",
    yaml: "Generated ODL YAML",
    copy: { idle: "Copy YAML", copied: "Copied", failed: "Copy failed" },
    status: {
      idle: "",
      copied: "YAML copied to clipboard",
      failed: "Clipboard access failed",
    },
    automaticLayout:
      "Positions reflect the current layout. Use dashboard YAML or Media Source to retain automatic reflow.",
  },

  yaml: {
    eyebrow: "All settings",
    title: "Dashboard YAML",
    description:
      "Change anything in this dashboard. Apply updates Design in one step you can undo, and Save stays separate. Comments are not kept.",
    text: "Dashboard YAML",
    pending: "Your changes are not applied yet.",
    leaveTitle: "Apply your YAML changes?",
    leaveBody:
      "The dashboard does not have the changes you made to its YAML yet.",
    discard: "Discard changes",
    reviewTitle: "Check the new web addresses",
    displayUnlinked:
      "This dashboard is no longer linked to its display because the size changed.",
    addressStays:
      "A widget uses a web address by default, so the address cannot be left out. Apply again and keep it, or change the widget.",
  },

  /**
   * Labels of form and inspector fields. One entry per concept, shared by
   * every place that shows it.
   */
  fields: {
    anchor: "Anchor",
    name: "Dashboard name",
    language: "Language",
    timeFormat: "Time format",
    hours24: "24 hours",
    hours12: "12 hours",
    timeFormatHelp: "Each widget uses its own switch until you choose.",
    resolution: "Resolution",
    width: "Width",
    height: "Height",
    palette: "Palette",
    background: "Background",
    advanced: "Advanced display options",
    padding: "Outer padding",
    snapSize: "Snap size",
    mediaAsDesigned: "Media Source picture as designed",
    mediaAsDesignedHelp: (rotation: number): string =>
      rotation === 0
        ? "The picture of the Media Source is the same either way: this dashboard is not turned."
        : [
            "The picture of the Media Source keeps the orientation you see in the designer,",
            "which suits a preview or a card. It is not turned for the display, so to show",
            `it with opendisplay.upload_image set rotation to ${rotation}.`,
            "Left off, the picture is turned for the display.",
            "What the editor sends to a device is always turned for it.",
          ].join(" "),
    x: "X",
    y: "Y",
    pictureWidth: "Picture width",
    pictureHeight: "Picture height",
    innerPadding: "Inner padding",
    boxWidth: "Box width",
    boxHeight: "Box height",
    largestSize: "Largest size",
    smallestSize: "Smallest size",
  },

  /** The generic display offered when none of the catalogued panels fits. */
  customDisplay: { manufacturer: "Custom", name: "Custom display" },

  anchors: {
    lt: "Top left",
    mt: "Top center",
    rt: "Top right",
    lm: "Middle left",
    mm: "Center",
    rm: "Middle right",
    lb: "Bottom left",
    mb: "Bottom center",
    rb: "Bottom right",
  },

  iconPicker: {
    noMatch: "No icons found",
    search: "Search icons…",
    none: "No icons found",
    add: "Add icon",
    remove: "Remove icon",
    left: "Move left",
    right: "Move right",
    empty: "No icon",
  },

  pointsField: {
    x: "X",
    y: "Y",
    add: "Add point",
    remove: (number: number): string => `Remove point ${number}`,
  },

  fontField: {
    choose: "Choose a font",
    loading: "Loading fonts…",
    missing: (name: string): string => `${name} (not installed)`,
  },

  settings: {
    title: "Settings",
    subtitle: "Displays, fonts, widgets and a look at your dashboards",
    open: "Open settings",
    back: "Back to dashboards",
    sections: "Settings sections",
    tabs: {
      overview: "Overview",
      displays: "Displays",
      fonts: "Fonts",
      widgets: "Widgets",
    },
    about: {
      overview: "A look at what you have built so far.",
      displays:
        "Your displays, and the dashboard that Studio keeps up to date on each of them. Studio sends it again when something in it changes. Most changes here are saved at once. Where there is a Save button, press it.",
      fonts:
        "Fonts decide how every text is drawn. Install a font once, then pick it in any Font field of an element or a widget.",
      widgets:
        "Widgets read your entities, calendars and forecasts and draw them for you. Add a package to get more of them.",
    },
    abilities: {
      install: "Install",
      preview: "Preview",
      remove: "Remove",
      reload: "Reload",
      add: "Add a package",
    },
    overview: {
      dashboards: "Dashboards",
      elements: "Elements placed",
      widgetsInstalled: "Widgets installed",
      fontsInstalled: "Fonts installed",
      mostUsed: "Widgets in your dashboards",
      noneUsed: "No widget is on a dashboard yet.",
      times: (count: number): string => `${count}×`,
      assistantsOn: "AI assistants: on",
      assistantsOff: "AI assistants: off",
      changeAssistants: "Change this in Home Assistant",
    },
    fonts: {
      install: "Install font",
      installing: "Installing…",
      dropHint: "Drop .ttf or .otf files here",
      limit: (size: string): string => `Up to ${size} each`,
      bundled: "Comes with OpenDisplay",
      unused: "Not used",
      usedIn: (count: number): string =>
        `Used in ${count} ${count === 1 ? "dashboard" : "dashboards"}`,
      noPreview: "No preview",
      sample: "Aa Zażółć gęślą 0123",
      list: "Installed fonts",
      remove: (name: string): string => `Remove ${name}`,
      removeTitle: (name: string): string => `Remove ${name}?`,
      removeUnusedBody:
        "The font file is deleted. You can install it again at any time.",
      removeUsedBody: (count: number, names: string): string =>
        `It is used in ${count} ${count === 1 ? "dashboard" : "dashboards"}: ${names}. Their text is drawn with the default font until you install it again.`,
      removeAction: "Remove font",
      eyebrow: "Fonts",
      installFailed: "Could not install the font",
      removeFailed: "Could not remove the font",
      loadFailed: "Could not load the fonts",
      notFontFile: (name: string): string =>
        `${name} is not a .ttf or .otf file`,
      errors: {
        invalid_font: "That file is not a font the renderer can read",
        unsupported_type: "Only .ttf and .otf files can be installed",
        invalid_size: "A font file must not be empty or larger than 2 MB",
        invalid_name: "That file name cannot be used for a font",
        font_exists: "A font with that name is already installed",
        reserved_name:
          "That name belongs to a font that comes with OpenDisplay",
        font_in_use: "Dashboards still use that font",
        bundled_font: "A font that comes with OpenDisplay cannot be removed",
        not_found: "That font is not installed",
      } as Record<string, string>,
    },
    widgets: {
      upload: "Add package",
      noPreview: "No picture yet",
      reload: "Reload widgets",
      builtin: "Built in",
      custom: "Yours",
      fromIntegration: (integration: string): string => `From ${integration}`,
      version: (version: string): string => `Version ${version}`,
      defaultSize: "Default size",
      errors: "Packages that did not load",
      list: "Installed widgets",
      packages: {
        eyebrow: "Widgets",
        dropHint: "Drop a package here, one .zip file",
        limit: (size: string): string => `Up to ${size}`,
        reading: "Reading…",
        busy: "Please wait…",
        notZip: (name: string): string => `“${name}” is not a .zip file.`,
        onlyOne: "Add one package at a time.",
        unreadable: "The file could not be read. Choose it again.",
        author: (name: string): string => `Author: ${name}`,
        authorAsSaid: "as the file says",
        noAuthor: "Author not provided",
        authorBefore: (name: string): string => `Author until now: ${name}`,
        noAuthorBefore: "Author until now: not provided",
        installed: (version: string): string => `Installed: ${version}`,
        unknownVersion: "unknown",
        isNew: (version: string): string => `New: ${version}`,
        usedIn: (count: number, names: string): string =>
          `Used in ${count} ${count === 1 ? "dashboard" : "dashboards"}: ${names}`,
        trust: "Only install packages from people you trust.",
        trustBody:
          "A package is a program. It runs inside Home Assistant and can read and change everything there, also passwords and devices. OpenDisplay Studio cannot check what it does.",
        installTitle: (name: string): string => `Install “${name}”?`,
        install: "Install",
        updateTitle: (name: string): string => `Update “${name}”?`,
        update: "Update",
        olderTitle: (name: string): string =>
          `Install an older version of “${name}”?`,
        installOlder: "Install older version",
        olderNote: (version: string): string =>
          `This is older than the installed ${version}. Settings made with the newer one ` +
          "may not work.",
        replaceTitle: (name: string): string => `Replace “${name}”?`,
        replace: "Replace",
        sameNote:
          "It has the same version number as the installed one, but the files differ.",
        unknownNote:
          "Studio cannot read which version is installed. It is replaced as a whole.",
        identicalTitle: (name: string): string =>
          `“${name}” is already installed`,
        identicalNote:
          "The installed package has exactly these files. If the widget is not in the Library, choose “Reload widgets”.",
        checkoutTitle: (name: string): string =>
          `“${name}” cannot be replaced here`,
        checkoutNote: (path: string): string =>
          "The installed folder is a checkout of Git, whose history would be lost. Move " +
          `the folder ${path} to another place by hand, then add the package again.`,
        againNote:
          "What is installed has changed meanwhile, for example in another window. Please look again.",
        breaksTitle: (name: string): string => `Install “${name}” anyway?`,
        breaksBody:
          "What is listed here cannot be used with this version. Nothing of it is lost: it works again with the version you have now.",
        breaksWithNewBody:
          "What is listed here cannot be used with this package. Nothing of it is lost: it works again when you remove the package.",
        installAnyway: "Install anyway",
        removeLabel: (name: string): string => `Remove ${name}`,
        removeTitle: (name: string): string => `Remove “${name}”?`,
        removeBody:
          "Its folder is deleted from Home Assistant. Keep the .zip file if you may want it back. If something still uses the package, Studio asks you once more.",
        remove: "Remove",
        inUseTitle: (name: string): string => `Remove “${name}” anyway?`,
        inUseBody:
          "What is listed here still uses it. Dashboards and templates keep its settings and show a placeholder until you add the package again.",
        inUseTakenOver: (integration: string): string =>
          `The integration “${integration}” brings a widget with the same ID, which takes ` +
          "its place. What is listed here does not work with it. Dashboards and templates keep their settings, " +
          "but you cannot add the package again while the integration is active.",
        inUseBlocked: (integration: string): string =>
          `The integration “${integration}” brings a widget with the same ID, but that one ` +
          "did not load. What is listed here stops working. Dashboards and templates keep their settings, " +
          "but you cannot add the package again while the integration is active.",
        removeAnyway: "Remove anyway",
        losses: {
          dashboards: "Dashboards",
          templates: "Templates",
          widgets: "Other widgets that need this package",
        },
        installing: (name: string): string => `“${name}” is being installed…`,
        removing: (name: string): string => `“${name}” is being removed…`,
        workingBody:
          "This can take up to a minute and a half. You can close this window: the work goes on, and Studio tells you when it is done.",
        isInstalled: (name: string): string => `“${name}” is installed.`,
        inLibrary: "You find it in the Library.",
        isUpdated: (name: string, version: string): string =>
          `“${name}” is updated to version ${version}.`,
        isOtherVersion: (name: string, version: string): string =>
          `“${name}” is installed in version ${version}.`,
        isRemoved: (name: string): string => `“${name}” is removed.`,
        takenOver: (integration: string): string =>
          `The widget of the integration “${integration}” takes its place now.`,
        successorHangs: (integration: string): string =>
          `The integration “${integration}” brings a widget with the same ID, which would ` +
          "take its place, but it did not finish loading. Disable the integration, then remove the package.",
        removalNotChecked:
          "Studio could not find out in time what would stop working. Restart Home Assistant, then try again.",
        brokenNow: "Dashboards that cannot be shown now",
        failedNow: "Packages that do not load any more",
        installedNotLoaded: (name: string): string =>
          `“${name}” is installed, but it did not load.`,
        removedNotLoaded: (name: string): string =>
          `“${name}” is removed, but the widgets did not load again.`,
        hangs: (folder: string, seconds: string, path: string): string =>
          `The package “${folder}” did not finish loading within ${seconds} seconds, so ` +
          `the widgets from before are still used. Repair or delete the folder ${path} ` +
          "by hand, then choose “Reload widgets”.",
        tooBusy: (seconds: string): string =>
          `Home Assistant was too busy or its disk too slow to load them within ${seconds} ` +
          "seconds, so the widgets from before are still used. Choose “Reload widgets” " +
          "to try again, or restart Home Assistant if this does not help.",
        oldStillUsed:
          "The widgets from before are still used. Choose “Reload widgets” to try again.",
        failsInPlace:
          "You can remove it in the list of the widgets, or add a repaired version.",
        maybeInstalled: (name: string): string =>
          `Studio does not know whether “${name}” was installed.`,
        maybeRemoved: (name: string): string =>
          `Studio does not know whether “${name}” was removed.`,
        connectionLost:
          "The connection to Home Assistant was lost. The work goes on there unless Home Assistant was stopped, and the list of the widgets changes when it is done.",
        lookAgain: "Choose “Reload widgets” to see what is there now.",
        notAdded: (name: string): string => `“${name}” cannot be installed.`,
        notInstalled: (name: string): string =>
          `“${name}” was not installed. Nothing has changed.`,
        notRemoved: (name: string): string =>
          `“${name}” was not removed. Nothing has changed.`,
        waitsForAnswer: (name: string): string =>
          `Studio has a question about “${name}”. You find it in the settings, under Widgets.`,
        reason: "Reason:",
        noAnswer: "Home Assistant did not answer. Try again.",
        comesWith: (integration: string): string =>
          `Its widget comes with the integration “${integration}” and is updated with it.`,
        errors: {
          invalid_package:
            "The file is not a package that Studio can use. Its author can repair it.",
          package_too_large:
            "A package can have up to 2 MB as a .zip file, and 8 MB and 200 files when it is unpacked.",
          several_packages:
            "The file holds several packages. Add one package at a time.",
          needs_newer_studio:
            "It needs a newer version of OpenDisplay Studio. Update Studio first.",
          reserved_id:
            "Its ID belongs to a widget that comes with OpenDisplay Studio. The author has to choose another ID.",
          changed_upload:
            "The file is not the one you confirmed. Choose it again.",
          is_checkout:
            "The installed folder is a checkout of Git, whose history would be lost. Move it out of the folder of the widgets by hand.",
          load_failed: "It could not be loaded. Its author can repair it.",
          not_found:
            "There is no such package any more. Choose “Reload widgets” to see what is there.",
          write_failed:
            "Home Assistant could not write its files. The disk may be full, or a right may be missing.",
        } as Record<string, string>,
      },
    },
  },

  dashboardStatus: {
    draft: "Draft",
    ready: "Ready",
  },

  rangesField: {
    from: "From",
    color: "Color",
    add: "Add range",
    remove: (number: number): string => `Remove range ${number}`,
    hint: "Each range lasts until the next one starts. The first starts at the lowest value.",
  },

  seriesField: {
    entity: "Entity",
    settings: "Line settings",
    add: "Add series",
    remove: (number: number): string => `Remove series ${number}`,
  },

  /** A color or the visibility that depends on an entity. */
  entityRules: {
    startColor: "Change with an entity",
    startVisible: "Show only when …",
    normalColor: "If no rule fits, it is this color.",
    visible: (entity: string): string =>
      `Only shown in some states of ${entity}`,
    comparison: "Comparison",
    comparisons: {
      above: "is above",
      below: "is below",
      equal: "is",
      not_equal: "is not",
    },
    value: "Value",
    ruleColor: "Color of the rule",
    rule: (number: number): string => `Rule ${number}`,
    add: "Add rule",
    removeRule: (number: number): string => `Remove rule ${number}`,
    order: "The first rule that fits counts.",
    unfinished: "The rule counts once you have set a value.",
    replacing: "Until you set a value, the rule from before applies.",
    emptyState: "Without a value, it stands for an empty state.",
    remove: "Remove rules",
    /** A button that is there for several fields, for those who only hear it. */
    named: (action: string, field: string): string => `${action}: ${field}`,
  },

  entityValue: {
    show: "Show an entity",
    writeText: "Write text instead",
    entity: "Entity",
    decimals: "Decimals",
    unit: "Unit",
    asReported: "As reported",
    noUnit: "None",
    own: "Own",
    ownUnit: "Own unit",
    before: "Before",
    after: "After",
    spacesHelp:
      "Spaces count. Add a space after “Kitchen:” if you want “Kitchen: 21.5”.",
  },

  importDialog: {
    eyebrow: "Import",
    heading: "Import a dashboard",
    replaces:
      "Importing replaces the elements of this dashboard. It uses the file’s language and time format when present. The name, status and display settings stay the same.",
    replacesBasic:
      "Importing replaces the grid and all widgets of this dashboard. It uses the file’s language and time format when present. The name, status and display settings stay the same.",
    gridLost: {
      title: "The grid cannot be restored",
      help: "The file comes from an older version of Studio, which did not save the grid of a Basic dashboard. The import makes an Advanced dashboard with every widget where it was.",
    },
    missingWidgets: {
      title: "Widgets that are not installed",
      help: "They stay in the dashboard and show a placeholder until you install them.",
    },
    missingFonts: {
      title: "Fonts that are not installed",
      help: "Text in these fonts is drawn in another font until you add them in the settings.",
    },
    entities: {
      heading: "Choose your entities",
      nothingToChoose: "Check the entities",
      help: "The file has the entities of whoever made it. Choose yours instead. A field you leave empty keeps the entity of the file, and you can change it later.",
      slotsHelp:
        "The dashboard needs these from your home. What you leave empty stays empty, and you can fill it later.",
      yours: "Your entity",
      missing: "This entity is not in your Home Assistant.",
      exists: (name: string): string => `You have this one too: ${name}`,
      usedBy: (names: string): string => `Used by: ${names}`,
      upTo: (count: number): string => `You can choose up to ${count}.`,
      nothingFits:
        "You have no entity that fits everything that uses this. It stays as it is.",
      templatesTitle: "Templates",
      templatesHelp:
        "These templates use entities too. If you choose another entity above, it is replaced here as well.",
      inTemplate: (names: string): string => `Entities in it: ${names}`,
      unclear:
        "Check this one yourself after the import. It may use entities, devices or areas in a way Studio cannot change, so that part stays as it is.",
      unknownFilter:
        "Studio does not know one of the filters for what fits here, so it cannot offer you anything. It stays as it is. Check it yourself after the import.",
      unclearWidgets: (names: string): string =>
        "Check these widgets yourself after the import. They use something else of a home, " +
        `such as a device or an area, and keep what the file has: ${names}`,
      tooMany:
        "There are too many entities or templates to ask you about each. What is in the file keeps its entities. Check it yourself after the import.",
      notInstalled: (names: string): string =>
        "These widgets are not installed, so Studio cannot tell which entities they use. " +
        `They keep what the file has: ${names}`,
      next: "Next",
      back: "Back",
      skip: "Skip",
    },
    webAddresses: {
      title: "Pictures from the web",
      help: "The dashboard can load these addresses each time it is drawn. Their servers can see that, and your home's internet address. Each is shown with its server, which can send Studio on to another one. An address with media-source:// belongs to an integration of your Home Assistant, which may contact the internet. Leave out every address you do not trust. Nothing is loaded before you confirm.",
      usedBy: (names: string): string => `Used by: ${names}`,
      template:
        "This is a template. It can send values from your Home Assistant to the server.",
      shortened: (count: number): string =>
        `The text goes on for ${count} more characters.`,
      leaveOut: "Leave out:",
      serverUnknown: "Server not known",
      otherServerUnknown: "Maybe another server, not known",
      leaveAllOut: "Leave out all",
      keepAll: "Keep all",
      imagesLeftOut: (names: string): string =>
        `These images are left out of the dashboard: ${names}`,
      optionsLeftOut: (names: string): string =>
        `These widgets stay, without the setting that has the address: ${names}`,
    },
    adjusted:
      "The file was made for a larger display, so some elements were made smaller or moved nearer. Move them where you want after the import.",
    confirm: "Import",
  },

  imagePicker: {
    address: "Address or path",
    media: "Choose from media",
    entity: "Camera or image entity",
    hint: "A file of the media browser (local media, Image upload and other sources that are a file on this server), a camera or image entity, or a web address. Streams and online services cannot be drawn.",
    unsupported:
      "Not a web address, a camera or image entity, a media source, or a file of /local or /media.",
    empty: "No image",
  },

  mediaFolder: {
    shows: (folder: string): string => `Selected folder: “${folder}”`,
    ownMedia: "Choose a picture from Home Assistant's own media.",
  },

  photoPart: {
    choose: "Choose the visible part",
    help: "The bright part stays, the rest is cut off. Drag anywhere on the photo to move it, or use the arrow keys.",
    fits: "The whole photo fits in its frame. Nothing is cut off, so there is nothing to choose.",
    changing: (entity: string): string =>
      `This is the picture that “${entity}” has now. The same place stays in every later one.`,
    frame: "Visible part",
    place: (across: string, down: string): string =>
      `${across} % from left to right, ${down} % from top to bottom`,
    across: (across: string): string => `${across} % from left to right`,
    down: (down: string): string => `${down} % from top to bottom`,
    loading: "Loading the photo…",
    failed: (reason: string): string => `The photo cannot be loaded: ${reason}`,
    noAnswer: "Home Assistant does not answer",
    tryAgain: "Try again",
    center: "Center",
    use: "Use this part",
    locked: "The element is locked. Unlock it to choose the visible part.",
    fromTemplate: (field: string): string =>
      `A template decides about “${field}”. Remove it to choose the visible part.`,
    partFromTemplate:
      "A template decides which part is visible. Remove it in the YAML tab to choose the part here.",
    noFrame:
      "The size of the element is not known: it is hidden, has no room or is not drawn yet.",
    changed:
      "The photo or its element was changed meanwhile, so no part was chosen.",
  },
  keptPicture: {
    keep: "Keep in the dashboard",
    help: "Saves the picture of now with the dashboard, just large enough for its frame.",
    loading: "Loading the picture…",
    place: "In the dashboard",
    size: (size: string, left: string): string =>
      `In the dashboard, ${size} KB. ${left} KB left.`,
    locked:
      "The element is locked. Unlock it to keep its picture in the dashboard.",
    fromTemplate: (field: string): string =>
      `A template decides about “${field}”. Remove it to keep the picture in the dashboard.`,
    crop: "“Crop” would show another part of the smaller picture. Choose “Cover” to keep it.",
    tooLarge: (left: string): string =>
      `The picture does not fit into the dashboard, which has ${left} KB left for pictures. ` +
      "Make its element smaller, or remove another picture that is in the dashboard.",
    changed:
      "The picture was not kept: something else was opened or changed meanwhile. Try again.",
  },
  svgDrawing: {
    title: "SVG drawing",
    description: "A logo or an icon that you paste as text.",
    help: "Paste the text of an SVG drawing, or choose its file. Studio checks it before you add it.",
    text: "Text of the drawing",
    choose: "Choose a file",
    check: "Check",
    checking: "Checking…",
    picture: "The drawing as it will be shown",
    leftOut: "Not everything can be shown",
    add: "Add to dashboard",
    noRoom: (left: string): string =>
      `The drawing does not fit into the dashboard, which has ${left} KB left for pictures. ` +
      "Remove another picture that is in the dashboard, or make the drawing simpler.",
    full: (limit: string): string =>
      `The dashboard already has ${limit} elements, the most it can have. Delete one first.`,
    failed: (reason: string): string =>
      `The drawing cannot be checked: ${reason}`,
    /** `Refusal` and `Problem` of the backend, and a file that is none. */
    reasons: {
      too_long: "The drawing is too long. It can have 100 KB at most.",
      broken:
        "The text is broken or not complete. Copy all of it, from “<svg” to “</svg>”.",
      not_svg: "This is not an SVG drawing. Its text begins with “<svg”.",
      own_entities:
        "The drawing uses abbreviations of its own, which can be dangerous. In Illustrator, " +
        "save it again without “Preserve Illustrator Editing Capabilities”.",
      too_deep:
        "Something in the drawing repeats itself, or too many groups are inside each other. " +
        "Ungroup some of them in your drawing program.",
      too_many_shapes:
        "The drawing has too many shapes. It can have 2,000, and repeated ones count each time.",
      too_many_effects:
        "The drawing has too many effects: filters, masks, patterns, clipping paths and markers. " +
        "It can have 50 together.",
      no_size:
        "The drawing needs a “viewBox”, or a width and a height. " +
        "Its sides can be from 0.001 to 1,000,000 long, and none more than 1,000 times the other.",
      nothing_to_draw:
        "Nothing is left to draw. Studio draws no text: turn it into paths in your drawing program.",
      unavailable: "This Home Assistant cannot draw SVG.",
      too_slow:
        "It takes too long to draw this. Make the drawing simpler, with fewer effects.",
      failed: "This drawing cannot be drawn. Make it simpler.",
      no_text: "This file cannot be read as an SVG drawing.",
    },
    ignored: {
      text: "Text is missing. Turn it into paths in your drawing program to keep it.",
      pictures: "Photos and other pictures in the drawing are missing.",
      animation: "Animations are missing. The drawing stands still.",
      scripts: "Scripts and parts of web pages are missing.",
      links: "Links to something outside the drawing are missing.",
      rules: "Some style rules are missing, such as those for dark mode.",
      other: "Some parts that Studio does not know are missing.",
    },
  },
  photo: {
    upload: "Upload a photo",
    uploading: "The photo is uploaded",
    uploadingFile: (name: string): string => `Uploading “${name}”…`,
    saved: (place: string): string =>
      `Photo saved. In Home Assistant you find it under Media → ${place}.`,
    savedOnly: (name: string, place: string): string =>
      `“${name}” is not used, because the dashboard was changed meanwhile. It is saved ` +
      `under Media → ${place}, so you can still choose it with “Choose from media”.`,
    onlyFirst: "Of several files, only the first one is uploaded.",
    stopped: "The upload was stopped. The dashboard stays as it is.",
    busy: (name: string): string =>
      `“${name}” is still on its way. Wait until it is there, or cancel it.`,
    locked: (name: string): string =>
      `“${name}” is locked. Unlock it to give it another picture.`,
    template: (name: string): string =>
      `A template chooses the picture of “${name}”. Remove the template in the ` +
      "properties to give it a photo.",
    notInBasic:
      "A Basic dashboard shows Inklets only. For a photo, use an Advanced dashboard: “Copy as Advanced” in the list of dashboards makes one of this.",
    problems: {
      tooLarge: (name: string): string =>
        `“${name}” is too large. A photo can have at most 16 MB. Make it smaller and try again.`,
      heic: (name: string): string =>
        `Studio cannot read the kind of photo that “${name}” is (HEIC). Save it as JPEG ` +
        "and try again.",
      notAPhoto: (name: string): string =>
        `“${name}” is not a photo that Studio can show. Use a JPEG, PNG, WebP, GIF or BMP file.`,
      damaged: (name: string): string =>
        `“${name}” cannot be opened. It may be damaged or incomplete. Try another file.`,
      unreadable: (name: string): string =>
        `“${name}” cannot be read. A folder cannot be uploaded, only a photo.`,
    },
    noMediaFolder:
      "Home Assistant does not find a media folder, so the photo cannot be saved. Check that every folder under “media_dirs” in the file configuration.yaml exists. Without that entry, it is the folder /media on Home Assistant OS.",
    notAllowed:
      "Home Assistant did not take the photo. Sign in again, or ask an administrator: only administrators can upload.",
    noRoom: (limit: string): string =>
      `The dashboard already has ${limit} elements, the most it can have. ` +
      "Delete one, or drop the photo on an Image element.",
    tooLargeForServer:
      "The photo is too large for the way to Home Assistant, such as a proxy. Make it smaller, or upload it at home.",
    notStored:
      "Home Assistant could not save the photo. Its disk can be full, or its media folder can be write-protected. The log of Home Assistant says more.",
    refused: (status: string): string =>
      `Home Assistant did not take the photo (error ${status}). Its log says more.`,
    offline: (name: string): string =>
      `“${name}” could not be uploaded. Check the connection to Home Assistant and try again.`,
  },

  colors: {
    clear: "Clear color",
    none: "None",
    accent: "Accent",
    custom: "Custom color…",
    customField: "Custom color",
    lacking: (color: string): string =>
      `${color} (not a color of this display)`,
    madeOfDots: "Made of dots",
    gray: (level: number): string => `Gray ${level}`,
    keep: (color: string): string => `Keep ${color}`,
    replacementFor: (color: string): string => `Replacement for ${color}`,
    names: {
      black: "Black",
      white: "White",
      red: "Red",
      yellow: "Yellow",
      blue: "Blue",
      green: "Green",
      orange: "Orange",
      light_gray: "Light gray",
      gray: "Gray",
      dark_gray: "Dark gray",
      light_red: "Pink",
      dark_red: "Dark red",
      light_yellow: "Light yellow",
      dark_yellow: "Dark yellow",
      light_green: "Light green",
      dark_green: "Dark green",
      light_blue: "Light blue",
      dark_blue: "Dark blue",
      light_orange: "Light orange",
      dark_orange: "Dark orange",
    },
  },

  palettes: {
    bw: "Black / white",
    bwr: "Black / white / red",
    bwy: "Black / white / yellow",
    bwry: "Black / white / red / yellow",
    spectra6: "Spectra 6 · black / white / red / yellow / blue / green",
    seven_color: "Seven colors · Spectra 6 and orange",
    grayscale4: "Grayscale · 4 levels",
    grayscale16: "Grayscale · 16 levels",
  },

  /** Splitting a region of a basic dashboard in two. */
  split: {
    selectFirst: "Select a region to split it into two.",
    title: (letter: string): string => `Split region ${letter} into two`,
    tooNarrow: (letter: string, pixels: number, needed: number): string =>
      `Region ${letter} is ${pixels} px wide. Side by side needs ${needed} px.`,
    tooLow: (letter: string, pixels: number, needed: number): string =>
      `Region ${letter} is ${pixels} px high. One above the other needs ${needed} px.`,
    gridTooLarge:
      "The grid is larger than the display. To split a region, use fewer columns or rows, or a smaller Gap or Outer padding.",
    tooManySplits: "There are as many split regions as Studio can keep.",
  },
  basic: {
    modeTitle: "Editor",
    basic: "Basic",
    basicHint: "A grid of regions, a widget in each.",
    advanced: "Advanced",
    advancedHint: "Place every element freely.",
    badgeBasic: "Basic",
    badgeAdvanced: "Advanced",
    stepsLabel: "Editor steps",
    stepLayout: "Layout",
    stepWidgets: "Widgets",
    widgetsHeading: "Widgets",
    layoutTitle: "Layout",
    layoutHeading: "Regions",
    readyMadeHeading: "Ready-made layouts",
    readyMade: {
      "one-region": "One region",
      "two-columns": "Two columns",
      "two-rows": "Two rows",
      "three-columns": "Three columns",
      "three-rows": "Three rows",
      "two-by-two": "Two by two",
      "large-top": "Large on top",
      "large-bottom": "Large at the bottom",
      "large-left": "Large on the left",
      "large-right": "Large on the right",
    },
    leftOutTitle: (count: number): string =>
      count === 1 ? "One widget does not fit" : `${count} widgets do not fit`,
    leftOutBody: (count: number): string =>
      count === 1
        ? "The new layout has too few regions. This widget will be removed. You can restore it with Undo."
        : "The new layout has too few regions. These widgets will be removed. You can restore them with Undo.",
    changeLayout: "Change layout",
    gridHeading: "Grid",
    columns: "Columns",
    rows: "Rows",
    gap: "Gap",
    regionsHeading: "Regions",
    regionsHint:
      "Click a region to choose it. Click another region to join it with this one, or press Escape to choose a different one. Double-click a joined or split region to undo that. Drag a line between regions to change their size.",
    joinStarted: (letter: string): string =>
      `Click another region to join it with ${letter}.`,
    joinInvalid: "That would cut a region in two.",
    cancelJoin: "Cancel",
    regionCount: (count: number): string =>
      `${count} ${count === 1 ? "region" : "regions"}`,
    cell: (row: number, column: number): string =>
      `Cell in row ${row} and column ${column}`,
    regionSize: (columns: number, rows: number): string =>
      `${columns}×${rows} region`,
    regionPixels: (width: number, height: number): string =>
      `${width}×${height} px`,
    betweenColumns: (first: number, second: number): string =>
      `Line between columns ${first} and ${second}`,
    betweenRows: (first: number, second: number): string =>
      `Line between rows ${first} and ${second}`,
    betweenRegions: (first: string, second: string): string =>
      `Line between regions ${first} and ${second}`,
    leftAndRight: (left: number, right: number): string =>
      `Left ${left} px, right ${right} px`,
    aboveAndBelow: (above: number, below: number): string =>
      `Above ${above} px, below ${below} px`,
    widgetNeeds: (name: string, pixels: number): string =>
      `${name} needs at least ${pixels} px`,
    partNeeds: (pixels: number): string =>
      `Every part needs at least ${pixels} px`,
    region: (name: string): string => `Region ${name}`,
    emptyRegion: "Empty region",
    emptyRegionHint: "Pick a widget from the list.",
    moveHere: "Move here",
    swapWith: (name: string): string => `Swap with ${name}`,
    movedTo: (name: string, region: string): string =>
      `${name} moved to region ${region}`,
    swapped: (
      name: string,
      region: string,
      other: string,
      otherRegion: string
    ): string =>
      `${name} moved to region ${region}, ${other} to region ${otherRegion}`,
    noEmptyRegion: "Every region already holds a widget.",
    layoutStepHint:
      "Draw the regions first, then fill them on the Widgets tab.",
    widgetsStepHint:
      "Drag a widget into a region, or click one to fill the selected region.",
  },
} as const;
