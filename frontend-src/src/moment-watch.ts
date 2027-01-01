import type { ReactiveController, ReactiveControllerHost } from "lit";
import { nextMoment } from "./display-rules";
import type { ScheduledDisplay } from "./types";

/** It looks at the clock again at least this often. A much longer timer would run at once. */
const LONGEST_WAIT_MS = 24 * 60 * 60 * 1000;

/**
 * Draws an element again once a time of its displays is over, also if no news of that come.
 * `others` are the times that only this element shows.
 */
export class MomentWatch implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;
  private readonly displays: () => ScheduledDisplay[];
  private readonly others: (display: ScheduledDisplay) => string[];
  private timer?: ReturnType<typeof setTimeout>;

  public constructor(
    host: ReactiveControllerHost & HTMLElement,
    displays: () => ScheduledDisplay[],
    others: (display: ScheduledDisplay) => string[] = () => []
  ) {
    this.host = host;
    this.displays = displays;
    this.others = others;
    host.addController(this);
  }

  public hostConnected(): void {
    // Home Assistant can put the panel back later. The timer starts again with the update.
    this.host.requestUpdate();
  }

  public hostUpdated(): void {
    clearTimeout(this.timer);
    if (!this.host.isConnected) return;
    const now = new Date();
    const waits = this.displays().flatMap(
      (one) => nextMoment(one, now, this.others(one)) ?? []
    );
    if (waits.length === 0) return;
    this.timer = setTimeout(
      () => this.host.requestUpdate(),
      Math.min(...waits, LONGEST_WAIT_MS)
    );
  }

  public hostDisconnected(): void {
    clearTimeout(this.timer);
  }
}
