import { describe, expect, it, vi } from "vitest";
import type { WatchHost } from "./live-watch";
import { ProposalDesk } from "./proposal-desk";
import { strings } from "./strings";
import { dashboardWith } from "./test-support";
import type { Dashboard, HomeAssistant, ProposalsNews } from "./types";

const PROPOSAL = {
  id: "proposal",
  revision: 1,
  createdAt: "",
  client: "",
  dashboardId: "open",
  name: "Hall",
};

/** A desk that shows a proposal for the dashboard in `work`, and what it asks for. */
const deskFor = async (work: { open: Dashboard }) => {
  const callWS = vi.fn(async () => ({ revision: 1 }));
  const connection = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    subscribeMessage: async (tell: (news: ProposalsNews) => void) => {
      tell({ proposals: [PROPOSAL] });
      return async () => {};
    },
  };
  const hass = { callWS, connection } as unknown as HomeAssistant;
  const host = { hass, addController: vi.fn(), requestUpdate: vi.fn() };
  const desk = new ProposalDesk(host as unknown as WatchHost, () => work.open);
  desk.hostUpdated();
  await vi.waitFor(() => expect(desk.waiting).toHaveLength(1));
  desk.show(PROPOSAL);
  await vi.waitFor(() => expect(desk.review).toBeDefined());
  return { desk, callWS };
};

describe("ProposalDesk", () => {
  it("asks again once the work in the editor is another", async () => {
    const work = { open: dashboardWith([]) };
    const { desk, callWS } = await deskFor(work);
    desk.hostUpdated();
    expect(callWS).toHaveBeenCalledTimes(1);

    work.open = dashboardWith([]);
    desk.hostUpdated();

    expect(callWS).toHaveBeenCalledTimes(2);
    expect(desk.review).toBeUndefined();
    expect(desk.notice).toBe(strings.proposals.somethingChanged);
  });

  it("stays open and takes no other decision until one is carried out", async () => {
    const { desk } = await deskFor({ open: dashboardWith([]) });
    const { promise, reject } = Promise.withResolvers<boolean>();
    const first = desk.decide(() => promise, String);
    const second = vi.fn();
    await desk.decide(second, String);
    desk.close();
    reject(new Error("no"));
    await first;

    expect(second).not.toHaveBeenCalled();
    expect(desk.shown).toEqual(PROPOSAL);
    expect(desk.error).toBe("Error: no");
  });
});
