import type { ReactiveController, ReactiveControllerHost } from "lit";

/** It looks at the clock again at least this often. A much longer timer would run at once. */
const LONGEST_WAIT_MS = 24 * 60 * 60 * 1000;

/** Draws an element again once a time in it is over, also if the news about that do not come. */
export class MomentWatch implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;
  private readonly wait: () => number | undefined;
  private timer?: ReturnType<typeof setTimeout>;

  /** `wait` says in how many milliseconds the first of the times is over, if there is one. */
  public constructor(
    host: ReactiveControllerHost & HTMLElement,
    wait: () => number | undefined
  ) {
    this.host = host;
    this.wait = wait;
    host.addController(this);
  }

  public hostConnected(): void {
    // Home Assistant can put the panel back later. The timer starts again with the update.
    this.host.requestUpdate();
  }

  public hostUpdated(): void {
    clearTimeout(this.timer);
    if (!this.host.isConnected) return;
    const wait = this.wait();
    if (wait === undefined) return;
    this.timer = setTimeout(
      () => this.host.requestUpdate(),
      Math.min(wait, LONGEST_WAIT_MS)
    );
  }

  public hostDisconnected(): void {
    clearTimeout(this.timer);
  }
}
