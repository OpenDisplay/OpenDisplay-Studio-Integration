import type { Readings } from "./display-health";
import { LiveWatch, type WatchHost } from "./live-watch";
import * as api from "./studio-api";
import type { DisplayHealthNews } from "./types";

/** Knows the condition of all displays, as long as its element is shown. */
export class HealthWatch extends LiveWatch<DisplayHealthNews> {
  public readings: Readings = new Map();

  public constructor(host: WatchHost) {
    super(host, api.subscribeDisplayHealth);
  }

  protected onNews(news: DisplayHealthNews): void {
    this.readings = new Map(news.displays.map((one) => [one.deviceId, one]));
    super.onNews(news);
  }
}
