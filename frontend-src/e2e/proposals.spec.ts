import { expect, test, type Page } from "@playwright/test";
import {
  callCount,
  changeDisplay,
  fileWithAddresses,
  expectFocusStaysIn,
  lastCall,
  openDashboardMenu,
  openGallery,
  openKitchen,
  PHOTO_ADDRESS,
  watchRequests,
} from "./helpers";
import type { MockProposal } from "../src/dev-proposals";
import type { Dashboard, HomeAssistant } from "../src/types";

/** What AI assistants propose: in the gallery, in the editor, and the dialog about one. */

const REVIEW = "opendisplay_studio/review_proposal";
const DISCARD = "opendisplay_studio/discard_proposal";
const MARK = "With changes of an AI assistant.";

const CHANGE: MockProposal = {
  id: "proposal-1",
  revision: 1,
  createdAt: "2026-07-25T10:00:00Z",
  client: "assistant",
  dashboardId: "demo",
  name: "Kitchen display",
  note: "A shorter text.",
  itemId: "temperature",
  options: { showName: false },
};

const propose = (page: Page, ...proposals: MockProposal[]) =>
  page.evaluate(
    (waiting) => window.__ODS_E2E__.proposals.set(waiting),
    proposals
  );

const section = (page: Page) =>
  page.getByRole("region", { name: "Proposals of AI assistants" });
const hint = (page: Page) =>
  page.getByText("An AI assistant proposes changes to this dashboard.");
const reviewButton = (page: Page) =>
  page.getByRole("button", { name: /^Review/ });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Changes to “Kitchen display”" });
const proposalDialog = (page: Page) => page.locator("ods-proposal-dialog");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const nameField = (page: Page) =>
  page.getByRole("textbox", { name: "Dashboard name" });

test("a proposal in the gallery opens over its dashboard and can be discarded", async ({
  page,
}) => {
  await openGallery(page);
  await expect(section(page)).toHaveCount(0);
  await propose(page, CHANGE);

  await section(page)
    .getByRole("button", {
      name: /^Review: Changes to “Kitchen display”, Jul 25, 2026/,
    })
    .click();
  await expect(nameField(page)).toHaveValue("Kitchen display");
  await expect(dialog(page)).toContainText("A shorter text.");
  await expect(dialog(page).getByRole("listitem")).toContainText(
    "Show name: no"
  );
  await dialog(page).getByRole("button", { name: "Discard" }).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  expect(await lastCall(page, DISCARD)).toMatchObject({
    proposal_id: "proposal-1",
    revision: 1,
  });
});

test("a proposal is checked again when it or the list changes", async ({
  page,
}) => {
  await openKitchen(page);
  await propose(page, CHANGE);
  await reviewButton(page).click();
  await expect(dialog(page)).toContainText("Show name: no");

  await propose(page, {
    ...CHANGE,
    revision: 2,
    options: { showIcon: false },
  });
  await expect(dialog(page)).toContainText("Show icon: no");
  await expect(dialog(page)).toContainText(
    "Something changed. Check the proposal again."
  );
  expect(await callCount(page, REVIEW)).toBe(2);

  await propose(page);
  await expect(dialog(page)).toContainText(
    "This proposal does not wait any more."
  );
  await expect(button(page, "Discard")).toHaveCount(0);
  await expect(dialog(page).getByRole("listitem")).toHaveCount(0);
});

test("the hint and the dialog fit a phone and work with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openKitchen(page);
  // Each of these characters is written out.
  await propose(page, { ...CHANGE, name: "a\u200b".repeat(50) });
  await expect(hint(page)).toBeVisible();
  await reviewButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(proposalDialog(page)).toContainText("Show name: no");
  await expectFocusStaysIn(page, "ods-proposal-dialog");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(360);
  const body = await proposalDialog(page).locator(".body").boundingBox();
  expect(body?.height).toBeGreaterThan(150);
  for (const name of ["Close", "Discard", "Apply"]) {
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press("Escape");

  await expect(proposalDialog(page)).toHaveCount(0);
  await expect(reviewButton(page)).toBeFocused();
});

const PREVIEW = "opendisplay_studio/compose_preview";
const CREATE = "opendisplay_studio/create_dashboard";
const UPDATE = "opendisplay_studio/update_dashboard";
const addresses = (page: Page) => page.locator("ods-import-dialog");

const editedDashboard = async (page: Page) => {
  const call = await lastCall(page, PREVIEW);
  return call?.dashboard as Dashboard;
};
const withNames = (showName: boolean) => [
  expect.objectContaining({
    widget: expect.objectContaining({
      options: expect.objectContaining({ showName }),
    }),
  }),
];

test("Apply is one undo step on top of unsaved work and saves nothing", async ({
  page,
}) => {
  await openKitchen(page);
  await nameField(page).fill("My kitchen");
  await propose(page, CHANGE);
  await reviewButton(page).click();
  await button(page, "Apply").click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await expect
    .poll(() => editedDashboard(page))
    .toMatchObject({ id: "demo", name: "My kitchen", items: withNames(false) });
  await expect(button(page, "Save")).toBeEnabled();
  expect(await callCount(page, UPDATE)).toBe(0);

  await button(page, "Undo").click();
  await expect
    .poll(() => editedDashboard(page))
    .toMatchObject({ name: "My kitchen", items: withNames(true) });
  expect(await editedDashboard(page)).not.toHaveProperty("assistantChanges");
});

test("a separate Draft leaves the open dashboard as it is", async ({
  page,
}) => {
  await openKitchen(page);
  await propose(page, CHANGE);
  await reviewButton(page).click();
  await expect(dialog(page)).toContainText("A Draft is saved at once.");
  await button(page, "Open as separate Draft").click();

  await expect(nameField(page)).toHaveValue("Kitchen display copy");
  await expect(dialog(page)).toHaveCount(0);
  expect(await lastCall(page, CREATE)).toMatchObject({
    dashboard: { id: "", status: "draft", items: withNames(false) },
  });
  const stored = await page.evaluate(() => window.__ODS_E2E__.dashboards());
  expect(stored.find(({ id }) => id === "demo")?.items).toEqual(
    withNames(true)
  );
});

test("a new dashboard asks about its web addresses before it is a Draft", async ({
  page,
}) => {
  const requests = watchRequests(page);
  await openGallery(page);
  const { dashboard } = JSON.parse(fileWithAddresses());
  dashboard.items = dashboard.items.slice(0, 1);
  await propose(page, {
    ...CHANGE,
    dashboardId: null,
    name: "Garden",
    dashboard: { ...dashboard, name: "Garden" },
  });
  await reviewButton(page).click();
  await expect
    .poll(() => lastCall(page, "opendisplay_studio/preview_sending"))
    .toMatchObject({ without_web: true });
  await button(page, "Open as Draft").click();
  await expect(addresses(page)).toContainText(PHOTO_ADDRESS);
  await addresses(page).getByRole("button", { name: "Cancel" }).click();
  await expect(addresses(page)).toHaveCount(0);
  await expect(proposalDialog(page).getByRole("dialog")).toBeFocused();
  expect(await callCount(page, CREATE)).toBe(0);
  expect(requests).toEqual([]);

  await button(page, "Open as Draft").click();
  await addresses(page).getByRole("button", { name: "Open as Draft" }).click();
  await expect(nameField(page)).toHaveValue("Garden");
  expect(await callCount(page, DISCARD)).toBe(1);
});

test("Apply shows the proposal again after a save somewhere else", async ({
  page,
}) => {
  await openKitchen(page);
  await propose(page, CHANGE);
  await reviewButton(page).click();
  await expect(dialog(page)).toContainText("Show name: no");
  await page.evaluate(() =>
    window.__ODS_E2E__.saveElsewhere("demo", { status: "ready" })
  );
  await button(page, "Apply").click();

  await expect(dialog(page)).toContainText(
    "Something changed. Check the proposal again."
  );
  await expect(button(page, "Undo")).toBeDisabled();
  expect(await callCount(page, DISCARD)).toBe(0);
  await button(page, "Apply").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Undo")).toBeEnabled();
});

test("a proposal cannot be applied while another dashboard is open", async ({
  page,
}) => {
  await openKitchen(page);
  await nameField(page).fill("My kitchen");
  await button(page, "Dashboards").click();
  const cellarId = await page.evaluate(async () => {
    const panel = document.querySelector("ods-app") as unknown as {
      hass: HomeAssistant;
    };
    const { hass } = panel;
    const [kitchen] = window.__ODS_E2E__.dashboards();
    const { dashboard } = await hass.callWS<{ dashboard: Dashboard }>({
      type: "opendisplay_studio/create_dashboard",
      dashboard: { ...kitchen, id: "", name: "Cellar" },
    });
    return dashboard.id;
  });
  await propose(page, { ...CHANGE, dashboardId: cellarId, name: "Cellar" });

  await reviewButton(page).click();
  await expect(proposalDialog(page)).toContainText("Show name: no");
  await expect(button(page, "Open as separate Draft")).toBeEnabled();
  await expect(button(page, "Apply")).toHaveCount(0);
});

test("saving changes of an assistant asks once and marks the version", async ({
  page,
}) => {
  await openKitchen(page);
  await changeDisplay(page, "hallway", {
    schedule: { dashboardId: "demo", automatic: true },
  });
  await propose(page, CHANGE);
  await reviewButton(page).click();
  await button(page, "Apply").click();
  await button(page, "Set Ready").click();

  await button(page, "Save").click();
  const question = page.getByRole("dialog", {
    name: "Save the changes of the AI assistant?",
  });
  await expect(question.getByRole("listitem")).toHaveText(
    /^Hallway.* \(usual dashboard\)$/
  );
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  expect(await callCount(page, UPDATE)).toBe(0);

  // Two presses make one question, and overwriting another save has its own.
  await page.evaluate(() =>
    window.__ODS_E2E__.saveElsewhere("demo", { name: "Theirs" })
  );
  await page.keyboard.press("Control+s");
  await page.keyboard.press("Control+s");
  await question.getByRole("button", { name: "Save" }).click();
  await expect(question).toHaveCount(0);
  await page.getByRole("button", { name: /^Overwrite the newer/ }).click();
  await question.getByRole("button", { name: "Save" }).click();
  await expect(button(page, "Save")).toBeDisabled();
  await nameField(page).fill("My kitchen");
  await button(page, "Save").click();
  await expect.poll(() => callCount(page, UPDATE)).toBe(3);
  await expect(question).toHaveCount(0);

  await button(page, "Dashboards").click();
  await openDashboardMenu(page, "My kitchen");
  await page.getByRole("menuitem", { name: /^Earlier versions/ }).click();
  const versions = page.getByRole("dialog", { name: "Earlier versions" });
  await expect(versions.getByRole("listitem")).toHaveCount(3);
  await expect(versions.getByRole("listitem").first()).toContainText(MARK);
  await expect(versions.getByText(MARK)).toHaveCount(1);
});
