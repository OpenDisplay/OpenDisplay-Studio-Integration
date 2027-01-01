import { refusal } from "./dev-refusal";
import type {
  DisplayDevice,
  DisplayHealth,
  DisplayHealthNews,
  HomeAssistant,
} from "./types";

type Tell = (news: DisplayHealthNews) => void;

/** Nothing is known of a display until a test says so. */
export const UNKNOWN_HEALTH: Omit<DisplayHealth, "deviceId"> = {
  battery: null,
  isReachable: null,
  signal: null,
  lastContactAt: null,
  firmware: null,
  model: null,
  capabilities: null,
  lastConfirmed: null,
  lastHandedOver: null,
  lastProblem: null,
  waiting: null,
};

/** What the harness tells about the condition of each display. */
export class MockHealth {
  private readonly listeners = new Set<Tell>();
  private readonly known = new Map<string, Partial<DisplayHealth>>();
  private readonly devices: () => DisplayDevice[];
  private neverReached: string[] = [];
  private isRefusing = false;

  constructor(devices: () => DisplayDevice[]) {
    this.devices = devices;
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

  public change(deviceId: string, changes: Partial<DisplayHealth>): void {
    this.known.set(deviceId, { ...this.known.get(deviceId), ...changes });
    this.tell();
  }

  /** From now on displays of these names were set up, but never reached. */
  public setNeverReached(names: string[]): void {
    this.neverReached = names;
    this.tell();
  }

  public refuse(isRefusing: boolean): void {
    this.isRefusing = isRefusing;
  }

  private news(): DisplayHealthNews {
    const displays = this.devices().map(({ id }) => ({
      ...UNKNOWN_HEALTH,
      ...this.known.get(id),
      deviceId: id,
    }));
    return { displays, neverReached: this.neverReached };
  }

  private tell(): void {
    for (const tell of this.listeners) tell(structuredClone(this.news()));
  }
}
