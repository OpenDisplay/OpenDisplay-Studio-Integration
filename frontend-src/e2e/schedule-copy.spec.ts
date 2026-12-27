import { expect, test, type Locator, type Page } from "@playwright/test";
import { back, details, KEPT, openDisplays, row } from "./displays-helpers";
import { changeDisplay } from "./helpers";
import { PHONE } from "./narrow-helpers";

/** The schedule of the hallway goes to the kitchen, after a look at what changes. */

const REVIEW = "opendisplay_studio/review_schedule_copy";
const COPY = "opendisplay_studio/copy_display_schedule";
const HALLWAY = "Hallway display";
const KITCHEN = "Kitchen e-paper";
const RULE = {
  id: "r",
  name: "Laundry",
  enabled: true,
  triggers: [{ trigger: "time", at: "07:00:00" }],
  show: { dashboardId: "weather" },
  forMinutes: 10,
  until: null,
  urgent: false,
};
const AFTER = {
  schedule: { ...KEPT, quietHours: { from: "22:00", to: "06:00" } },
  rules: [RULE],
};
const IN_WEATHER = {
  schedule: { ...KEPT, dashboardId: "weather" },
  rules: [],
};
const FITTING = {
  before: IN_WEATHER,
  after: AFTER,
  problems: [] as object[],
  notes: [] as object[],
  token: "first",
};

/**
 * What the backend answers, one after the other. The last one stays. An error has a code, and one
 * that is `held` comes only with `letGo`.
 */
type Answers = Record<string, Array<Record<string, unknown>>>;

const answerWith = (page: Page, answers: Answers) =>
  page.evaluate((queues) => {
    const calls: object[] = [];
    const { promise, resolve } = Promise.withResolvers<void>();
    Object.assign(window, { copyCalls: calls, letCopyGo: resolve });
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: { callWS: (message: { type: string }) => Promise<unknown> };
    };
    const { hass } = panel;
    const callWS = async (message: { type: string }): Promise<unknown> => {
      const queue = queues[message.type];
      if (!queue) return hass.callWS(message);
      calls.push(JSON.parse(JSON.stringify(message)));
      const answer = queue.length > 1 ? queue.shift()! : queue[0];
      if (answer.held) await promise;
      if ("code" in answer) throw answer;
      if ("stored" in answer) {
        window.__ODS_E2E__.displays.change("kitchen", answer.stored as object);
      }
      return answer;
    };
    panel.hass = { ...hass, callWS };
  }, answers);

const calls = (page: Page, type: string) =>
  page.evaluate(
    (wanted) =>
      (
        window as unknown as { copyCalls: Array<Record<string, unknown>> }
      ).copyCalls.filter((call) => call.type === wanted),
    type
  );

const letGo = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { letCopyGo: () => void }).letCopyGo()
  );

/** What stands in its slot is not inside the element with the role. */
const dialog = (page: Page) => page.locator("ods-confirm-dialog");
const button = (page: Page, name: string) =>
  dialog(page).getByRole("button", { name });
const replace = (page: Page) =>
  button(page, `Replace the schedule of ${KITCHEN}`);
const status = (page: Page) => dialog(page).getByRole("status");
/** Goes there as somebody without a mouse does. */
const tabTo = async (page: Page, wanted: Locator) => {
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press("Tab");
    if (await wanted.evaluate((one) => one.matches(":focus"))) return;
  }
  await expect(wanted).toBeFocused();
};
const open = (page: Page) =>
  details(page).getByRole("button", { name: "Copy to another display" });

/** The details of the hallway, beside a kitchen of the same size. */
const start = async (page: Page, answers: Answers, language = "en") => {
  await openDisplays(page, {
    devices: ["hallway", "kitchen"],
    language,
    settings: language === "de" ? "Einstellungen öffnen" : "Open settings",
  });
  await changeDisplay(page, "hallway", AFTER);
  await changeDisplay(page, "kitchen", {
    ...IN_WEATHER,
    width: 800,
    height: 480,
  });
  await row(page, HALLWAY).click();
  await answerWith(page, answers);
};
const choose = async (page: Page) => {
  await open(page).click();
  await button(page, KITCHEN).click();
};

test("a schedule is reviewed and copied with the keyboard", async ({
  page,
}) => {
  const notes = [{ code: "source_named", ruleId: "r", ruleName: "Laundry" }];
  await start(page, {
    [REVIEW]: [{ ...FITTING, notes }],
    [COPY]: [{ stored: AFTER }],
  });
  await open(page).focus();
  await page.keyboard.press("Enter");
  await tabTo(page, button(page, `${KITCHEN} · 800 × 480 px`));
  await page.keyboard.press("Enter");

  const changes = dialog(page).locator("dl");
  await expect(changes).toHaveText([
    /Now\s*Weather\s*After copying\s*My day/,
    /Now\s*None\s*After copying\s*22:00 – 06:00/,
    /Now\s*None\s*After copying\s*Laundry · Shows Weather for 10 minutes/,
  ]);
  const [before, after] = await changes
    .first()
    .locator("div")
    .evaluateAll((sides) => sides.map((side) => side.getBoundingClientRect()));
  expect(after.x).toBeGreaterThan(before.right);
  await expect(dialog(page).getByRole("alert")).toContainText("Laundry");
  await expect(status(page)).toContainText("You can copy now");
  await tabTo(page, replace(page));
  await page.keyboard.press("Enter");

  await expect(status(page)).toContainText(`${KITCHEN} has the schedule`);
  await expect(replace(page)).toHaveCount(0);
  expect(await calls(page, COPY)).toEqual([
    {
      type: COPY,
      from_device_id: "hallway",
      to_device_id: "kitchen",
      token: "first",
    },
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(open(page)).toBeFocused();
  await back(page).click();
  await expect(row(page, KITCHEN)).toContainText("My day");
});

test("to cancel changes nothing, and the next time begins with the choice", async ({
  page,
}) => {
  await start(page, { [REVIEW]: [FITTING], [COPY]: [{}] });
  await choose(page);
  // The second click of two was meant for what was there before.
  await replace(page).dispatchEvent("click", { detail: 2 });
  await expect(replace(page)).toBeVisible();
  await button(page, "Cancel").click();

  await expect(open(page)).toBeFocused();
  expect(await calls(page, COPY)).toEqual([]);
  await open(page).click();
  await expect(button(page, KITCHEN)).toBeVisible();
  await expect(replace(page)).toHaveCount(0);
});

test("only a display that can get the schedule is offered", async ({
  page,
}) => {
  await start(page, { [REVIEW]: [FITTING] });
  await changeDisplay(page, "kitchen", { width: 296, height: 128 });
  await open(page).click();
  await expect(dialog(page)).toContainText(`${KITCHEN} · 296 × 128 px`);
  await expect(button(page, KITCHEN)).toHaveCount(0);
  // There is nothing to confirm yet, so no empty button stands beside "Cancel".
  await expect(dialog(page).locator("ha-button:visible")).toHaveText("Cancel");
  await page.keyboard.press("Escape");

  // Without a dashboard or a list there is nothing to copy.
  await changeDisplay(page, "hallway", { schedule: null, rules: [] });
  await expect(details(page)).toBeVisible();
  await expect(open(page)).toHaveCount(0);
});

test("a dashboard that does not fit is named with its place, and nothing can be copied", async ({
  page,
}) => {
  const problem = {
    code: "display_size",
    place: "rule",
    ruleName: "Laundry",
    dashboardId: "small",
    dashboardName: "Badge",
    pictureSize: "296 x 128",
    displaySize: "800 x 480",
  };
  await start(page, { [REVIEW]: [{ ...FITTING, problems: [problem] }] });
  await choose(page);

  await expect(status(page)).toContainText("Nothing can be copied");
  await expect(dialog(page).getByRole("listitem")).toHaveText([
    /Laundry.*Badge/,
  ]);
  await expect(replace(page)).toHaveCount(0);
  await expect(button(page, "Allow updates")).toHaveCount(0);
});

test("a schedule that changed meanwhile and a lost answer lead to a new review", async ({
  page,
}) => {
  const changed = {
    ...FITTING,
    before: { schedule: { ...KEPT, longestMinutes: 120 }, rules: [] },
    token: "second",
  };
  await start(page, {
    [REVIEW]: [FITTING, changed, { ...changed, before: AFTER }],
    [COPY]: [{ code: "schedule_changed" }, { code: 3 }],
  });
  await choose(page);
  await replace(page).click();

  await expect(status(page)).toContainText("changed meanwhile");
  await expect(dialog(page)).toContainText("2 hours");
  // Nobody confirms with a second Enter what was not seen yet.
  await expect(replace(page)).not.toBeFocused();
  await expect(dialog(page)).toBeFocused();
  await replace(page).click();

  await expect(status(page)).toContainText(/does not know.*change nothing/);
  await expect(replace(page)).toHaveCount(0);
  expect((await calls(page, COPY)).map(({ token }) => token)).toEqual([
    "first",
    "second",
  ]);
});

test("the review follows the news about the display that was chosen", async ({
  page,
}) => {
  await start(page, {
    [REVIEW]: [FITTING, { ...FITTING, token: "second" }],
    [COPY]: [{ stored: AFTER }],
  });
  await choose(page);
  await expect(replace(page)).toBeVisible();
  await changeDisplay(page, "kitchen", { name: "Bedroom" });

  await expect(replace(page)).toHaveCount(0);
  await expect(status(page)).toContainText("changed meanwhile");
  await button(page, "Replace the schedule of Bedroom").click();
  await expect(status(page)).toContainText("Bedroom has the schedule");
  expect(await calls(page, COPY)).toMatchObject([{ token: "second" }]);
  await button(page, "Close").last().click();

  await open(page).click();
  await button(page, "Bedroom").click();
  await expect(status(page)).toContainText("You can copy now");
  await page.evaluate(() => window.__ODS_E2E__.setDevices(["hallway"], []));
  await changeDisplay(page, "hallway", {});
  await expect(status(page)).toContainText("does not know this display");
  await expect(dialog(page).locator("ha-button")).toHaveText("Close");
});

test("another size asks for a new review, and a lost answer is told also when the display is gone", async ({
  page,
}) => {
  await start(page, {
    [REVIEW]: [FITTING, { ...FITTING, token: "second" }],
    [COPY]: [{ held: true, code: 3 }],
  });
  await choose(page);
  await expect(replace(page)).toBeVisible();
  await changeDisplay(page, "kitchen", { width: 296, height: 128 });
  await expect(status(page)).toContainText("changed meanwhile");
  await replace(page).click();
  await page.evaluate(() => window.__ODS_E2E__.setDevices(["hallway"], []));
  await changeDisplay(page, "hallway", {});
  await letGo(page);

  await expect(status(page)).toContainText(
    /whether the schedule was copied.*does not know this display/
  );
  expect(await calls(page, COPY)).toMatchObject([{ token: "second" }]);
});

test("an answer that comes late is not for the dialog that was opened again", async ({
  page,
}) => {
  await start(page, {
    [REVIEW]: [
      { ...FITTING, held: true, token: "late" },
      { ...FITTING, token: "second" },
    ],
    [COPY]: [{ code: "unauthorized", message: "Unauthorized" }],
  });
  await choose(page);
  await expect(status(page)).toContainText("Looking");
  await button(page, "Cancel").click();
  await open(page).click();
  await letGo(page);
  await expect(button(page, KITCHEN)).toBeVisible();
  await expect(replace(page)).toHaveCount(0);

  await button(page, KITCHEN).click();
  await replace(page).click();
  expect(await calls(page, COPY)).toMatchObject([{ token: "second" }]);
  // Nothing was changed, so that is not the reason.
  await expect(dialog(page).getByRole("alert")).toHaveText("Unauthorized");
  await expect(dialog(page)).not.toContainText("changed meanwhile");
  await expect(replace(page)).toHaveCount(0);
});

test("the review says whose clock the times are of", async ({ page }) => {
  await start(page, { [REVIEW]: [FITTING] });
  const hint = "These times are those of Home Assistant.";
  await choose(page);
  await expect(replace(page)).toBeVisible();
  await expect(dialog(page)).not.toContainText(hint);
  await page.evaluate(() => {
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: object;
    };
    panel.hass = { ...panel.hass, config: { time_zone: "Asia/Tokyo" } };
  });
  await expect(dialog(page)).toContainText(hint);
});

test("turns that are too short for the other display need its agreement", async ({
  page,
}) => {
  const list = [
    { id: "a", dashboardId: "day", minutes: 10 },
    { id: "b", dashboardId: "weather", minutes: 30 },
  ];
  const schedule = { ...KEPT, dashboardId: null, list };
  const problem = {
    code: "turn_too_short",
    place: "list",
    entryId: "a",
    dashboardId: "day",
    dashboardName: "My day",
    minutes: 10,
    minimumMinutes: 15,
  };
  const allowed = {
    schedule: { ...schedule, minimumMinutes: 5 },
    rules: [],
  };
  await start(page, {
    [REVIEW]: [
      { ...FITTING, after: { schedule, rules: [] }, problems: [problem] },
      // Another turn became too short meanwhile.
      {
        ...FITTING,
        after: { schedule, rules: [] },
        problems: [{ ...problem, minutes: 5 }],
      },
      { ...FITTING, after: allowed, token: "second" },
    ],
    [COPY]: [{ stored: allowed }],
  });
  await choose(page);
  await expect(dialog(page).getByRole("listitem")).toContainText("My day");
  await expect(replace(page)).toHaveCount(0);
  await expect(dialog(page)).toContainText("empties the battery sooner");
  await button(page, "Allow updates every 10 minutes").click();
  await expect(button(page, "Allow updates every 5 minutes")).toBeVisible();
  await expect(replace(page)).toHaveCount(0);
  await button(page, "Allow updates every 5 minutes").click();

  await expect(
    dialog(page).getByRole("heading", { name: "Shortest interval" })
  ).toBeVisible();
  await expect(dialog(page)).toContainText("empties the battery sooner");
  await replace(page).click();
  await expect(status(page)).toContainText(`${KITCHEN} has the schedule`);
  const [asked, stored] = [await calls(page, REVIEW), await calls(page, COPY)];
  expect(asked.at(-1)).toMatchObject({ minimum_minutes: 5 });
  expect(stored).toMatchObject([{ minimum_minutes: 5, token: "second" }]);
});

test("the review fits a phone in German", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const notes = [{ code: "button_replaced", ruleId: "r", ruleName: "Laundry" }];
  await start(page, { [REVIEW]: [{ ...FITTING, notes }] }, "de");
  await details(page)
    .getByRole("button", { name: "Auf ein anderes Display kopieren" })
    .click();
  await button(page, KITCHEN).click();
  await expect(button(page, `Zeitplan von ${KITCHEN} ersetzen`)).toBeInViewport(
    { ratio: 1 }
  );

  const [before, after] = await dialog(page)
    .locator("dl")
    .first()
    .locator("div")
    .evaluateAll((sides) => sides.map((side) => side.getBoundingClientRect()));
  expect(after.y).toBeGreaterThanOrEqual(before.bottom);
  const widths = await dialog(page)
    .locator("#confirm-content")
    .evaluate((part) => [part.scrollWidth, part.clientWidth]);
  expect(widths[0]).toBe(widths[1]);
});
