import {
  changesToStore,
  scheduleFailure,
  scheduleOf,
} from "./display-schedules";
import type { DisplaySave } from "./display-saves";
import { codeFrom, isUnanswered } from "./error-message";
import { strings } from "./strings";
import * as api from "./studio-api";
import type {
  DisplaySchedule,
  HomeAssistant,
  ListEntry,
  ScheduleChange,
  ScheduledDisplay,
  SentListEntry,
} from "./types";

interface Change {
  deviceId: string;
  changes: ScheduleChange;
  /** The entries that the display had when it was sent. */
  oldIds: string[];
  /** Whether the last news since then say that it is stored. */
  isStored?: boolean;
}

interface Failure extends Change {
  text: string;
  /** No answer came, so the change may be stored. */
  isUnsure: boolean;
  /** What the backend calls that. */
  code?: string;
}

/** The IDs of the entries that a display has. */
export const entryIdsOf = (display: ScheduledDisplay): string[] =>
  (scheduleOf(display).list ?? []).map(({ id }) => id);

/** An entry that was sent without an ID got a new one, so none that was there before is it. */
const isSameList = (
  stored: ListEntry[],
  sent: SentListEntry[],
  oldIds: string[]
): boolean =>
  stored.length === sent.length &&
  sent.every(({ id, dashboardId, minutes }, place) => {
    const entry = stored[place];
    const isSame =
      entry.dashboardId === dashboardId && entry.minutes === minutes;
    const isIts =
      id === undefined ? !oldIds.includes(entry.id) : entry.id === id;
    return isSame && isIts;
  });

/** Whether a display has everything that was to be changed. `oldIds` are from before that. */
export const hasAll = (
  display: ScheduledDisplay,
  { list, ...others }: ScheduleChange,
  oldIds: string[]
): boolean => {
  const schedule = scheduleOf(display);
  const isSame =
    JSON.stringify({ ...schedule, ...others }) === JSON.stringify(schedule);
  return isSame && (!list || isSameList(schedule.list ?? [], list, oldIds));
};

/**
 * The changes that are on their way to the backend. Each is shown at once. When its answer
 * is there, what the backend tells counts again, whether it stored the change or not.
 */
export class ScheduleChanges {
  private sent: Change[] = [];
  private readonly failures = new Map<string, Failure>();
  private readonly onChange: () => void;

  public constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  /** A display as it is once all its changes are stored. */
  public applyTo(display: ScheduledDisplay): ScheduledDisplay {
    const mine = this.sent.filter(
      ({ deviceId }) => deviceId === display.deviceId
    );
    if (mine.length === 0) return display;
    const schedule = Object.assign(
      { ...scheduleOf(display) },
      ...mine.map(({ changes }) => changes)
    ) as DisplaySchedule;
    return { ...display, schedule, error: undefined };
  }

  /** Why the last change for a display was not stored. */
  public failureOf(deviceId: string): string {
    const failure = this.failures.get(deviceId);
    if (!failure) return "";
    return failure.isUnsure ? strings.displays.noAnswerHere : failure.text;
  }

  /** What became of the last list for a display. The page of the list says it in its words. */
  public listSaveOf(deviceId: string): DisplaySave {
    const isSaving = this.sent.some(
      (one) => one.deviceId === deviceId && one.changes.list !== undefined
    );
    const failure = this.failures.get(deviceId);
    if (!failure?.changes.list) return { isSaving, failure: "" };
    return { isSaving, failure: failure.text, code: failure.code };
  }

  /** For a failure that was told elsewhere. */
  public forgetFailure(deviceId: string): void {
    if (this.failures.delete(deviceId)) this.onChange();
  }

  /** The backend just told how the displays are. A change that nobody answered may be stored. */
  public noteDisplays(displays: ScheduledDisplay[]): void {
    for (const display of displays) {
      for (const change of this.sent) {
        if (change.deviceId !== display.deviceId) continue;
        change.isStored = hasAll(display, change.changes, change.oldIds);
      }
      const failure = this.failures.get(display.deviceId);
      if (
        failure?.isUnsure &&
        hasAll(display, failure.changes, failure.oldIds)
      ) {
        this.failures.delete(display.deviceId);
      }
    }
  }

  /** Stores a change. Says why that did not work, in words for any place of the panel. */
  public async send(
    hass: HomeAssistant,
    display: ScheduledDisplay,
    change: ScheduleChange
  ): Promise<string> {
    const { deviceId } = display;
    const changes = changesToStore(this.applyTo(display), change);
    const oldIds = entryIdsOf(display);
    const sent: Change = { deviceId, changes, oldIds };
    this.sent = [...this.sent, sent];
    this.failures.delete(deviceId);
    this.onChange();
    let text = "";
    try {
      await api.setDisplaySchedule(hass, deviceId, changes);
    } catch (error) {
      const isUnsure = isUnanswered(error);
      if (!isUnsure || !sent.isStored) {
        text = scheduleFailure(error);
        const code = codeFrom(error);
        this.failures.set(deviceId, { ...sent, text, isUnsure, code });
      }
    }
    this.sent = this.sent.filter((one) => one !== sent);
    this.onChange();
    return text;
  }
}
