import { expect, test, type Page } from "@playwright/test";
import {
  callCount,
  fileWithAddresses,
  expectFocusStaysIn,
  lastCall,
  openGallery,
  openKitchen,
  PHOTO_ADDRESS,
  watchRequests,
} from "./helpers";
import type { MockProposal } from "../src/dev-proposals";
import type { Dashboard } from "../src/types";

/** What AI assistants propose: in the gallery, in the editor, and the dialog about one. */

const REVIEW = "opendisplay_studio/review_proposal";
const DISCARD = "opendisplay_studio/discard_proposal";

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
const nameField = (page: Page) =>
  page.getByRole("textbox", { name: "Dashboard name" });

test("a proposal in the gallery opens over its dashboard and can be discarded", async ({
  page,
}) => {
  await openGallery(page);
  await expect(section(page)).toHaveCount(0);
  await propose(page, CHANGE);

  await section(page)
    .getByRole("button", { name: "Review: Changes to “Kitchen display”" })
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
  await expect(dialog(page).getByRole("listitem")).toHaveCount(0);
});

test("the hint and the dialog fit a phone and work with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openKitchen(page);
  await propose(page, CHANGE);
  await expect(hint(page)).toBeVisible();
  await reviewButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(dialog(page)).toContainText("Show name: no");
  await expectFocusStaysIn(page, "ods-proposal-dialog");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(360);
  await page.keyboard.press("Escape");

  await expect(dialog(page)).toHaveCount(0);
  await expect(reviewButton(page)).toBeFocused();
});

const PREVIEW = "opendisplay_studio/compose_preview";
const CREATE = "opendisplay_studio/create_dashboard";
const UPDATE = "opendisplay_studio/update_dashboard";
const addresses = (page: Page) => page.locator("ods-import-dialog");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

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
  await button(page, "Open as Draft").click();
  await expect(addresses(page)).toContainText(PHOTO_ADDRESS);
  await addresses(page).getByRole("button", { name: "Cancel" }).click();
  await expect(addresses(page)).toHaveCount(0);
  await expect(
    page.locator("ods-proposal-dialog").getByRole("dialog")
  ).toBeFocused();
  expect(await callCount(page, CREATE)).toBe(0);
  expect(requests).toEqual([]);

  await button(page, "Open as Draft").click();
  await addresses(page).getByRole("button", { name: "Apply" }).click();
  await expect(nameField(page)).toHaveValue("Garden");
  expect(await callCount(page, DISCARD)).toBe(1);
});
