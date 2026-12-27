import { refusal } from "./dev-refusal";
import { findItem } from "./tree";
import type {
  Dashboard,
  HomeAssistant,
  ProposalChange,
  ProposalReview,
  ProposalsNews,
  WaitingProposal,
  WidgetOptions,
} from "./types";

type Tell = (news: ProposalsNews) => void;

/** A proposal of a test: options for one Inklet, or a new dashboard. */
export interface MockProposal extends WaitingProposal {
  note: string;
  itemId?: string;
  options?: WidgetOptions;
  dashboard?: Dashboard;
}

/** The proposals of AI assistants, as a test sets them. The rules are those of the backend. */
export class MockProposals {
  private readonly listeners = new Set<Tell>();
  private proposals: MockProposal[] = [];
  private readonly stored: (id: string) => Dashboard;

  constructor(stored: (id: string) => Dashboard) {
    this.stored = stored;
  }

  public readonly subscribe: HomeAssistant["connection"]["subscribeMessage"] =
    async (callback) => {
      const tell = callback as Tell;
      this.listeners.add(tell);
      tell(this.news());
      return async () => {
        this.listeners.delete(tell);
      };
    };

  public set(proposals: MockProposal[]): void {
    this.proposals = proposals;
    for (const tell of this.listeners) tell(this.news());
  }

  public review(id: string, open?: Dashboard): ProposalReview {
    const proposal = this.proposals.find((waiting) => waiting.id === id);
    if (!proposal) throw refusal("proposal_unknown", "It does not wait");
    const { revision, note, dashboardId } = proposal;
    const about = { revision, note, savedAt: null, canApply: true, failed: [] };
    if (dashboardId === null) {
      const dashboard = structuredClone(proposal.dashboard!);
      return { ...about, before: null, dashboard, changes: [] };
    }
    const stored = this.stored(dashboardId);
    const before = structuredClone(open ?? stored);
    const savedAt = stored.updatedAt;
    return { ...about, savedAt, before, ...this.changed(before, proposal) };
  }

  public discard(id: string, revision: number): void {
    this.set(
      this.proposals.filter(
        (waiting) => waiting.id !== id || waiting.revision !== revision
      )
    );
  }

  private changed(
    before: Dashboard,
    { itemId = "", options = {} }: MockProposal
  ): { dashboard: Dashboard; changes: ProposalChange[] } {
    const dashboard = structuredClone(before);
    const item = findItem(dashboard.items, itemId);
    if (item?.kind !== "widget") throw new Error(`No Inklet ${itemId}`);
    const was = item.widget.options;
    item.widget.options = { ...was, ...options };
    const changes = Object.entries(options).map(([key, after]) => ({
      code: "changed" as const,
      id: itemId,
      name: item.name,
      field: ["widget", "options", key],
      before: was[key],
      after,
    }));
    return { dashboard, changes };
  }

  private news(): ProposalsNews {
    const proposals = this.proposals.map(
      ({ id, revision, createdAt, client, dashboardId, name }) => ({
        id,
        revision,
        createdAt,
        client,
        dashboardId,
        name,
      })
    );
    return structuredClone({ proposals });
  }
}
