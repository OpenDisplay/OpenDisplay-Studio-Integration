import { refusal } from "./dev-refusal";
import { createId } from "./ids";
import { roomProblem } from "./display-margins";
import { isSameRule, isUsable } from "./display-rules";
import {
  describedDashboard,
  hasUsual,
  NO_SCHEDULE,
  usesList,
} from "./display-schedules";
import type {
  Dashboard,
  DisplayDevice,
  DisplayRule,
  DisplaySchedule,
  DisplaysNews,
  HomeAssistant,
  ListEntry,
  ListTurn,
  Margins,
  Pause,
  ScheduledDisplay,
  StoredRule,
  UsualDashboard,
} from "./types";

type Tell = (news: DisplaysNews) => void;

const KEYS = [...Object.keys(NO_SCHEDULE), "list"] as Array<
  keyof DisplaySchedule
>;

/** What the backend takes of a rule. It refuses everything else. */
const RULE_KEYS = new Set([
  "id",
  "name",
  "enabled",
  "triggers",
  "show",
  "forMinutes",
  "until",
  "urgent",
]);

/** The harness's memory of what each display shows by itself. Nothing is ever sent by it. */
export class MockDisplays {
  private readonly listeners = new Set<Tell>();
  private readonly known = new Map<string, Partial<ScheduledDisplay>>();
  private readonly devices: () => DisplayDevice[];
  private readonly dashboards: () => Dashboard[];
  private isUnreadable = false;
  private arePausesLost = false;
  private isRefusing = false;

  constructor(devices: () => DisplayDevice[], dashboards: () => Dashboard[]) {
    this.devices = devices;
    this.dashboards = dashboards;
  }

  public readonly subscribe: HomeAssistant["connection"]["subscribeMessage"] =
    async (callback) => {
      if (this.isRefusing) throw refusal("unknown_command", "Unknown command.");
      const tell = callback as Tell;
      this.listeners.add(tell);
      tell(this.news());
      return async () => {
        this.listeners.delete(tell);
      };
    };

  public get listening(): number {
    return this.listeners.size;
  }

  /** What a display is like from now on, as if the backend found that out. */
  public change(deviceId: string, changes: Partial<ScheduledDisplay>): void {
    this.known.set(deviceId, { ...this.known.get(deviceId), ...changes });
    this.tell();
  }

  /** The file with the schedules cannot be read. */
  public loseSchedules(): void {
    this.isUnreadable = true;
    this.tell();
  }

  /** The file with the pauses cannot be read. */
  public losePauses(): void {
    this.arePausesLost = true;
    this.tell();
  }

  /** Home Assistant does not know the command, as while it starts. */
  public refuse(isRefusing: boolean): void {
    this.isRefusing = isRefusing;
  }

  public setSchedule(message: Record<string, unknown>): {
    schedule: DisplaySchedule;
  } {
    const deviceId = String(message.device_id);
    const display = this.news().displays.find(
      (one) => one.deviceId === deviceId
    );
    if (!display) throw refusal("display_unknown", "Unknown display");
    if (this.isUnreadable) throw refusal("save_unconfirmed", "Not readable");
    const changes = Object.fromEntries(
      KEYS.filter((key) => key in message).map((key) => [key, message[key]])
    ) as Partial<DisplaySchedule>;
    if (changes.dashboardId) this.check(changes.dashboardId);
    const before = display.schedule ?? NO_SCHEDULE;
    const isFirst = !hasUsual(display) && (changes.dashboardId || changes.list);
    if (changes.list) {
      changes.list = this.changedList(changes.list, before.list ?? []);
    }
    const schedule: DisplaySchedule = {
      ...before,
      ...(isFirst && { automatic: true }),
      ...changes,
    };
    const changed = { ...display, schedule };
    if (schedule.automatic && !hasUsual(changed)) {
      throw refusal("invalid_schedule", "automatic needs a dashboard");
    }
    const { minimumMinutes, longestMinutes } = schedule;
    const shortest = minimumMinutes ?? display.defaults.minimumMinutes;
    if (longestMinutes !== null && longestMinutes < shortest) {
      throw refusal("invalid_schedule", "longestMinutes is too short");
    }
    const isTurnChanged =
      changes.list !== undefined ||
      (usesList(changed) &&
        ("minimumMinutes" in changes || "dashboardId" in changes));
    const isTooShort = schedule.list?.some(
      ({ minutes }) => minutes !== null && minutes < shortest
    );
    if (isTurnChanged && isTooShort) {
      throw refusal("turn_too_short", "A turn is too short");
    }
    // Who chooses a usual dashboard, also the same one, or begins a list, ends what runs.
    const isChosen =
      changes.dashboardId || (usesList(changed) && !usesList(display));
    const ended = isChosen ? { running: null } : {};
    this.change(deviceId, { schedule, error: undefined, ...ended });
    return { schedule };
  }

  /** Gives new entries their IDs, and refuses what they cannot show. */
  private changedList(list: ListEntry[], known: ListEntry[]): ListEntry[] {
    if (list.length < 2 || list.length > 20) {
      throw refusal("invalid_schedule", "list must have 2 to 20 dashboards");
    }
    return list.map((entry) => {
      const old = known.find(({ id }) => id === entry.id);
      if (old?.dashboardId !== entry.dashboardId) this.check(entry.dashboardId);
      return { ...entry, id: old?.id ?? createId() };
    });
  }

  /** Ends or begins a pause, at the time that the page has. */
  public changePause(message: Record<string, unknown>): {
    pause: Pause | null;
  } {
    const deviceId = String(message.device_id);
    const isKnown = this.devices().some(({ id }) => id === deviceId);
    if (!isKnown) throw refusal("display_unknown", "Unknown display");
    if (this.arePausesLost) throw refusal("save_unconfirmed", "Not readable");
    const { minutes } = message as { minutes?: number | null };
    const end = new Date(Date.now() + (minutes ?? 0) * 60_000).toISOString();
    const isResumed = message.type === "opendisplay_studio/resume_display";
    const pause = isResumed ? null : { until: minutes === null ? null : end };
    this.change(deviceId, { pause });
    return { pause };
  }

  /** Stores a rule in place of the one with its ID, unless that is another one by now. */
  public setRule(message: Record<string, unknown>): { rule: DisplayRule } {
    const { rule, based_on: basedOn } = message as {
      rule: DisplayRule;
      based_on?: DisplayRule | null;
    };
    const unknown = Object.keys(rule).find((key) => !RULE_KEYS.has(key));
    if (unknown) throw refusal("invalid_rule", `${unknown} is not a setting`);
    if (rule.triggers.some(({ at }) => at === "")) {
      throw refusal("invalid_trigger", "expected HH:MM or HH:MM:SS");
    }
    const { deviceId, rules } = this.named(message);
    const known = rules.filter(isUsable).find(({ id }) => id === rule.id);
    // Without a rule to compare with, the backend replaces whatever is there.
    const isExpected =
      basedOn === undefined ||
      [basedOn, rule].some((one) => known && one && isSameRule(known, one));
    if (known && !isExpected) throw refusal("rule_changed", "Another rule");
    if (!known && basedOn === null) {
      this.change(deviceId, { rules: [...rules, rule] });
    } else this.replaceRule(message, rule.id, [rule]);
    return { rule };
  }

  public turnRule(message: Record<string, unknown>): null {
    const { rule_id: id, enabled } = message as {
      rule_id: string;
      enabled: boolean;
    };
    const { rules } = this.named(message);
    const known = rules.find((rule) => rule.id === id);
    if (known && !isUsable(known)) {
      throw refusal("invalid_rule", "The rule is damaged");
    }
    this.replaceRule(message, id, known ? [{ ...known, enabled }] : []);
    return null;
  }

  public deleteRule(message: Record<string, unknown>): null {
    this.replaceRule(message, String(message.rule_id), []);
    return null;
  }

  public endRules(message: Record<string, unknown>): null {
    const { deviceId } = this.named(message);
    this.change(deviceId, { running: null });
    return null;
  }

  private replaceRule(
    message: Record<string, unknown>,
    ruleId: string,
    replacement: StoredRule[]
  ): void {
    const { deviceId, rules } = this.named(message);
    const place = rules.findIndex(({ id }) => id === ruleId);
    if (place < 0) throw refusal("rule_unknown", "Unknown rule");
    this.change(deviceId, { rules: rules.toSpliced(place, 1, ...replacement) });
  }

  /** The display that a command is about. */
  private named(message: Record<string, unknown>): ScheduledDisplay {
    const display = this.news().displays.find(
      ({ deviceId }) => deviceId === message.device_id
    );
    if (!display) throw refusal("display_unknown", "Unknown display");
    return display;
  }

  public marginsOf(deviceId: string | null): Margins | undefined {
    return this.news().displays.find((one) => one.deviceId === deviceId)
      ?.margins;
  }

  public setMargins(message: Record<string, unknown>): { margins: Margins } {
    const deviceId = String(message.device_id);
    const margins = message.margins as Margins;
    const display = this.news().displays.find(
      (one) => one.deviceId === deviceId
    );
    if (!display?.width || !display.height || !display.isLoaded) {
      throw refusal("display_unavailable", "Not loaded");
    }
    const { width, height, limits } = display;
    if (roomProblem(margins, { width, height }, limits.hiddenShare)) {
      throw refusal("invalid_margins", "They hide too much");
    }
    this.change(deviceId, { margins, marginsError: undefined });
    return { margins };
  }

  /** Whether the pictures for a display have the mark of a low battery now. */
  public needsBatteryMark(deviceId: string | null): boolean {
    const battery = this.news().displays.find(
      (one) => one.deviceId === deviceId
    )?.battery;
    return Boolean(battery?.isLow && battery.isMarkShown);
  }

  public setBatteryMark(message: Record<string, unknown>): { shown: boolean } {
    const deviceId = String(message.device_id);
    const display = this.news().displays.find(
      (one) => one.deviceId === deviceId
    );
    if (!display) throw refusal("display_unknown", "Unknown display");
    const shown = Boolean(message.shown);
    const battery = display.battery && {
      ...display.battery,
      isMarkShown: shown,
    };
    this.change(deviceId, { battery, marginsError: undefined });
    return { shown };
  }

  /** Whose turn it is: as a test said, or the first one's. */
  private turn(known: Partial<ScheduledDisplay>): ListTurn | undefined {
    const { dashboardId, list = [] } = known.schedule ?? NO_SCHEDULE;
    if (dashboardId !== null || list.length === 0) return undefined;
    return known.turn ?? { entryId: list[0].id };
  }

  /** A test can say itself what another browser made of the dashboard. */
  private usual(display: ScheduledDisplay): UsualDashboard | null {
    const { schedule, turn } = display;
    const entry = schedule?.list?.find(({ id }) => id === turn?.entryId);
    const id = schedule?.dashboardId ?? entry?.dashboardId;
    return id ? describedDashboard(id, display, this.dashboards()) : null;
  }

  private check(dashboardId: string): void {
    const dashboard = this.dashboards().find(({ id }) => id === dashboardId);
    if (!dashboard) throw refusal("dashboard_unknown", "Unknown dashboard");
    if (dashboard.status !== "ready") {
      throw refusal("dashboard_draft", "This dashboard is a Draft");
    }
  }

  private news(): DisplaysNews {
    const displays = this.devices().map((device): ScheduledDisplay => {
      const known = this.known.get(device.id) ?? {};
      const display: ScheduledDisplay = {
        deviceId: device.id,
        name: device.name,
        isLoaded: true,
        width: device.width,
        height: device.height,
        power: "battery",
        battery: null,
        schedule: null,
        dashboard: null,
        defaults: { minimumMinutes: 15, longestMinutes: 60 },
        limits: {
          minimumMinutes: [1, 1440],
          longestMinutes: [5, 10_080],
          batteryMinutes: 15,
          hiddenShare: 0.5,
        },
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
        pending: null,
        rules: [],
        running: null,
        pause: null,
        ...known,
        turn: this.turn(known),
      };
      return { ...display, dashboard: this.usual(display) };
    });
    if (this.arePausesLost) {
      return { displays, pausesError: "pauses_unreadable" };
    }
    if (!this.isUnreadable) return { displays };
    return {
      displays: displays.map((display) => ({
        ...display,
        schedule: null,
        dashboard: null,
      })),
      error: "schedules_unreadable",
    };
  }

  /** Tells how everything is now, as after a change of a dashboard. */
  public tell(): void {
    for (const tell of this.listeners) tell(structuredClone(this.news()));
  }
}
