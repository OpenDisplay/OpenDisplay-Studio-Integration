import { expect, test, type Page } from "@playwright/test";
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

/** What the backend answers, one after the other. The last one stays. An error has a code. */
type Answers = Record<string, Array<Record<string, unknown>>>;

const answerWith = (page: Page, answers: Answers) =>
  page.evaluate((queues) => {
    const calls: object[] = [];
    Object.assign(window, { copyCalls: calls });
    const panel = document.querySelector("ods-app") as HTMLElement & {
      hass: { callWS: (message: { type: string }) => Promise<unknown> };
    };
    const { hass } = panel;
    const callWS = async (message: { type: string }): Promise<unknown> => {
      const queue = queues[message.type];
      if (!queue) return hass.callWS(message);
      calls.push(JSON.parse(JSON.stringify(message)));
      const answer = queue.length > 1 ? queue.shift()! : queue[0];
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

/** What stands in its slot is not inside the element with the role. */
const dialog = (page: Page) => page.locator("ods-confirm-dialog");
const button = (page: Page, name: string) =>
  dialog(page).getByRole("button", { name });
const replace = (page: Page) =>
  button(page, `Replace the schedule of ${KITCHEN}`);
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
  const notes = [{ code: "source_named", ruleName: "Laundry" }];
  await start(page, {
    [REVIEW]: [{ ...FITTING, notes }],
    [COPY]: [{ stored: AFTER }],
  });
  await open(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toContainText(
    `Which display gets the schedule of ${HALLWAY}?`
  );
  await button(page, `${KITCHEN} · 800 × 480 px`).focus();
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
  await expect(dialog(page).getByRole("alert")).toContainText(
    `Rule “Laundry”: What starts it still belongs to ${HALLWAY}.`
  );
  await replace(page).focus();
  await page.keyboard.press("Enter");

  await expect(dialog(page).getByRole("status")).toHaveText(
    `${KITCHEN} has the schedule of ${HALLWAY} now. You can change each on its own.`
  );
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
  await expect(dialog(page)).toContainText(
    `${KITCHEN} · 296 × 128 px · It has another size`
  );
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
  };
  await start(page, { [REVIEW]: [{ ...FITTING, problems: [problem] }] });
  await choose(page);

  await expect(dialog(page)).toContainText(
    `Nothing can be copied to ${KITCHEN} yet:`
  );
  await expect(dialog(page).getByRole("listitem")).toHaveText([
    "Rule “Laundry”: Badge (other size) · 296 x 128",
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

  const status = dialog(page).getByRole("status");
  await expect(status).toContainText("so nothing was copied");
  await expect(dialog(page)).toContainText("2 hours");
  // Nobody confirms with a second Enter what was not seen yet.
  await expect(replace(page)).not.toBeFocused();
  await expect(dialog(page)).toBeFocused();
  await replace(page).click();

  await expect(status).toHaveText(
    `${KITCHEN} has the same schedule as ${HALLWAY}. There is nothing to copy.`
  );
  await expect(replace(page)).toHaveCount(0);
  expect((await calls(page, COPY)).map(({ token }) => token)).toEqual([
    "first",
    "second",
  ]);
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
    schedule: { ...schedule, minimumMinutes: 10 },
    rules: [],
  };
  await start(page, {
    [REVIEW]: [
      { ...FITTING, after: { schedule, rules: [] }, problems: [problem] },
      { ...FITTING, after: allowed, token: "second" },
    ],
    [COPY]: [{ stored: allowed }],
  });
  await choose(page);
  await expect(dialog(page)).toContainText(
    "My day, number 1 in the list: 10 minutes is shorter than the shortest interval"
  );
  await expect(replace(page)).toHaveCount(0);
  await expect(dialog(page)).toContainText("empties the battery sooner");
  await button(page, "Allow updates every 10 minutes").click();

  await expect(
    dialog(page).getByRole("heading", { name: "Shortest interval" })
  ).toBeVisible();
  await expect(dialog(page)).toContainText("empties the battery sooner");
  await replace(page).click();
  await expect(dialog(page).getByRole("status")).toContainText("now");
  for (const type of [REVIEW, COPY]) {
    expect((await calls(page, type)).at(-1)).toMatchObject({
      minimum_minutes: 10,
    });
  }
});

test("the review fits a phone in German", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const notes = [{ code: "button_replaced", ruleName: "Laundry" }];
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
