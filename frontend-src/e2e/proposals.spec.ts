import { expect, test, type Page } from "@playwright/test";
import {
  callCount,
  expectFocusStaysIn,
  lastCall,
  openGallery,
  openKitchen,
} from "./helpers";
import type { MockProposal } from "../src/dev-proposals";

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
