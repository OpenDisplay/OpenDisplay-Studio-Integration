import { codeFrom, messageFrom } from "./error-message";
import { LiveWatch, type WatchHost } from "./live-watch";
import { sortedJson } from "./sorted-json";
import { strings } from "./strings";
import * as api from "./studio-api";
import type {
  Dashboard,
  ProposalReview,
  ProposalsNews,
  WaitingProposal,
} from "./types";

/** Knows the proposals of AI assistants that wait, and the one that the user looks at. */
export class ProposalDesk extends LiveWatch<ProposalsNews> {
  public shown?: WaitingProposal;
  public review?: ProposalReview;
  public notice = "";
  public error = "";
  public isBusy = false;
  /** Whether the proposal does not wait any more, so nothing can be decided. */
  public isOver = false;
  private readonly owner: WatchHost;
  private readonly workOn: (
    dashboardId: string | null
  ) => Dashboard | undefined;
  /** What the review is about: the dashboard as it was in the editor. */
  private reviewedWork?: Dashboard;
  /** Counts the questions; the answer to an earlier one is void. */
  private round = 0;

  /** `workOn` gives a dashboard as the editor has it now, if it is open there. */
  public constructor(host: WatchHost, workOn: ProposalDesk["workOn"]) {
    super(host, api.subscribeProposals);
    this.owner = host;
    this.workOn = workOn;
  }

  public get waiting(): WaitingProposal[] {
    return this.news?.proposals ?? [];
  }

  public show(proposal: WaitingProposal): void {
    this.shown = proposal;
    void this.ask();
  }

  /** Closes the dialog, but not while a decision is carried out. */
  public close(): void {
    if (this.isBusy) return;
    this.round += 1;
    this.shown = undefined;
    this.owner.requestUpdate();
  }

  /** Whether the review is about the dashboard in the editor, which alone can change. */
  public get isInEditor(): boolean {
    return this.reviewedWork !== undefined;
  }

  /** Whether the proposal or the work of the user is another one than in the review. */
  public get isOutdated(): boolean {
    const { shown, review, reviewedWork } = this;
    const listed = this.waiting.find(({ id }) => id === shown?.id);
    if (!shown || !listed || !review) return true;
    // The answer can be ahead of the list.
    const isCorrected = review.revision < listed.revision;
    return isCorrected || this.workOn(shown.dashboardId) !== reviewedWork;
  }

  /** The list and the work can change while the dialog is open. */
  public hostUpdated(): void {
    super.hostUpdated();
    if (this.isBusy || !this.review || !this.isOutdated) return;
    void this.ask(strings.proposals.somethingChanged);
  }

  private nextRound(): () => boolean {
    this.round += 1;
    const { round } = this;
    return () => round === this.round;
  }

  /** Loads what the proposal would change now. */
  private async ask(notice = ""): Promise<void> {
    const { hass } = this.owner;
    const isLatest = this.nextRound();
    const shown = this.waiting.find(({ id }) => id === this.shown?.id);
    this.review = undefined;
    this.isOver = !shown;
    this.notice = shown ? notice : "";
    this.error = shown ? "" : strings.proposals.gone;
    this.owner.requestUpdate();
    if (!hass || !shown) return;
    this.shown = shown;
    const work = this.workOn(shown.dashboardId);
    try {
      const review = await api.reviewProposal(hass, shown.id, work);
      if (!isLatest()) return;
      this.review = review;
      this.reviewedWork = work;
      // Somebody else saved the dashboard after it was opened here.
      if (work && work.updatedAt !== review.savedAt) {
        this.notice = strings.proposals.somethingChanged;
      }
    } catch (error) {
      if (!isLatest()) return;
      this.fail(error, messageFrom(error, strings.proposals.loadFailed));
    }
    this.owner.requestUpdate();
  }

  private fail(error: unknown, message: string): void {
    this.error = message;
    if (codeFrom(error) !== "proposal_unknown") return;
    this.review = undefined;
    this.isOver = true;
  }

  /**
   * Asks the backend directly before a decision is carried out, because the list can be late
   * and tells of no save. If the review is another one by now, the user gets that instead.
   */
  public async isConfirmed(): Promise<boolean> {
    const { hass } = this.owner;
    const { shown, review } = this;
    if (!hass || !shown || !review) return false;
    const isLatest = this.nextRound();
    const newest = await api.reviewProposal(hass, shown.id, this.reviewedWork);
    if (!isLatest() || this.isOutdated) return false;
    if (sortedJson(newest) === sortedJson(review)) return true;
    this.review = newest;
    this.notice = strings.proposals.somethingChanged;
    return false;
  }

  /**
   * Carries out a decision about the review, which says whether it is finished. A failure
   * keeps the dialog.
   */
  public async decide(
    carryOut: (review: ProposalReview) => Promise<boolean>,
    failure: (error: unknown) => string
  ): Promise<void> {
    const { review } = this;
    if (this.isBusy || !review) return;
    this.isBusy = true;
    this.notice = "";
    this.error = "";
    this.owner.requestUpdate();
    try {
      if (await carryOut(review)) this.shown = undefined;
    } catch (error) {
      this.fail(error, failure(error));
    } finally {
      this.isBusy = false;
      this.owner.requestUpdate();
    }
  }

  /** Forgets the proposal that is shown. One that was corrected since then still waits. */
  public async discard(): Promise<void> {
    const { hass } = this.owner;
    if (!hass || !this.shown || !this.review) return;
    await api.discardProposal(hass, this.shown.id, this.review.revision);
  }
}
