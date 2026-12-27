import { LiveWatch, type WatchHost } from "./live-watch";
import * as api from "./studio-api";
import type { DisplayHealth, DisplayHealthNews } from "./types";

/** Knows the condition of all displays, as long as its element is shown. */
export class HealthWatch extends LiveWatch<DisplayHealthNews> {
  public constructor(host: WatchHost) {
    super(host, api.subscribeDisplayHealth);
  }

  public find(deviceId: string): DisplayHealth | undefined {
    return this.news?.displays.find((one) => one.deviceId === deviceId);
  }
}
