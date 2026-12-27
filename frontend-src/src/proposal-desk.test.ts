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
  const callWS = vi.fn(async (): Promise<object> => {
    const { updatedAt } = work.open;
    return { revision: 1, savedAt: updatedAt };
  });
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

  it("takes no answer to an earlier question", async () => {
    const { desk, callWS } = await deskFor({ open: dashboardWith([]) });
    const late = Promise.withResolvers<object>();
    callWS.mockReturnValueOnce(late.promise);
    desk.show(PROPOSAL);
    desk.close();
    desk.show(PROPOSAL);
    await vi.waitFor(() => expect(desk.review).toBeDefined());

    late.reject(new Error("late"));
    await expect(late.promise).rejects.toThrow();

    expect(desk.review).toBeDefined();
    expect(desk.error).toBe("");
  });

  it("confirms only a review that is still the answer of the backend", async () => {
    const { desk, callWS } = await deskFor({ open: dashboardWith([]) });
    const decide = async (): Promise<boolean> => {
      let isConfirmed = false;
      await desk.decide(async () => {
        isConfirmed = await desk.isConfirmed();
        return isConfirmed;
      }, String);
      return isConfirmed;
    };
    const saved = { revision: 1, savedAt: "later" };
    callWS.mockResolvedValueOnce(saved);

    expect(await decide()).toBe(false);
    expect(desk.review).toEqual(saved);
    expect(desk.notice).toBe(strings.proposals.somethingChanged);

    callWS.mockResolvedValueOnce(saved);
    expect(await decide()).toBe(true);
    expect(desk.shown).toBeUndefined();
  });

  it("has nothing to decide about a proposal that is gone", async () => {
    const { desk, callWS } = await deskFor({ open: dashboardWith([]) });
    callWS.mockRejectedValueOnce({ code: "proposal_unknown", message: "" });

    await desk.decide(() => desk.isConfirmed(), String);

    expect(desk.shown).toEqual(PROPOSAL);
    expect(desk.review).toBeUndefined();
    expect(desk.isOver).toBe(true);
  });
});
