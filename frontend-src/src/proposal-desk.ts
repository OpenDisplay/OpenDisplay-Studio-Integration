import { messageFrom } from "./error-message";
import { LiveWatch, type WatchHost } from "./live-watch";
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
  private readonly owner: WatchHost;
  private readonly workOn: (
    dashboardId: string | null
  ) => Dashboard | undefined;
  /** What the review is about: the dashboard as it was in the editor. */
  private reviewedWork?: Dashboard;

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
    this.shown = undefined;
    this.owner.requestUpdate();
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

  /** Loads what the proposal would change now. */
  private async ask(notice = ""): Promise<void> {
    const { hass } = this.owner;
    const shown = this.waiting.find(({ id }) => id === this.shown?.id);
    this.review = undefined;
    this.notice = shown ? notice : "";
    this.error = shown ? "" : strings.proposals.gone;
    this.owner.requestUpdate();
    if (!hass || !shown) return;
    this.shown = shown;
    const work = this.workOn(shown.dashboardId);
    try {
      const review = await api.reviewProposal(hass, shown.id, work);
      if (this.shown !== shown) return;
      this.review = review;
      this.reviewedWork = work;
    } catch (error) {
      if (this.shown !== shown) return;
      this.error = messageFrom(error, strings.proposals.loadFailed);
    }
    this.owner.requestUpdate();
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
      this.error = failure(error);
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
