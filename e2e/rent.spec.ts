import { expect, test, type Browser, type Page } from "@playwright/test";
import { cleanup, shiftReservation } from "./db";

const stamp = String(Date.now()).slice(-5);
const CODE = `E2E${stamp}`;
const NAME = `E2E Rig ${stamp}`;
const emailDomain = "@renthub-e2e.example";
const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await cleanup("E2E", emailDomain);
});

const login = async (page: Page, who: "owner" | "desk") => {
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(`${who}@renthub.demo`);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en\/admin$/);
};
const newPage = async (browser: Browser) => (await browser.newContext()).newPage();

/** Fills and submits the public reservation form on the equipment page. */
async function reserveOnSite(page: Page, from: number, to: number, who: string) {
  await page.goto(`/en/equipment/${NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
  await page.getByLabel("First day").fill(addDays(from));
  await page.getByLabel("Last day").fill(addDays(to));
  await page.getByLabel("Your name").fill(`E2E ${who}`);
  await page.getByLabel("Email", { exact: true }).fill(`${who.toLowerCase()}-${stamp}${emailDomain}`);
  await page.getByRole("button", { name: "Reserve now" }).click();
}
const token = async (page: Page) => {
  await page.waitForURL(/\/en\/reservation\//);
  return new URL(page.url()).pathname.split("/").pop()!;
};

test("public site: languages, catalogue and SEO files", async ({ page, request }) => {
  await page.goto("/nl");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Huren, gebruiken, terugbrengen");
  await page.goto("/fr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Louez, utilisez, rendez");
  await page.goto("/en/equipment");
  expect(await page.getByTestId("equipment-card").count()).toBeGreaterThanOrEqual(8);
  await page.goto("/en/equipment?category=camping");
  await expect(page.getByRole("heading", { name: "4-person tent" })).toBeVisible();
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/en/equipment/hammer-drill");
  expect(sitemap).not.toContain("/admin");
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /*/reservation/");
  const res = await request.get("/en/reservation/not-a-real-token-123");
  expect(res.status()).toBe(404);
});

test("admin requires login; the front desk cannot create equipment or see activity", async ({ page }) => {
  await page.goto("/en/admin/calendar");
  await expect(page).toHaveURL(/\/en\/login/);
  await login(page, "desk");
  await page.goto("/en/admin/activity");
  await expect(page).toHaveURL(/\/en\/admin\?forbidden=1/);
  await page.goto("/en/admin/equipment");
  await expect(page.getByTestId("btn-create-equipment")).toHaveCount(0);
});

test("owner creates equipment; the customer sees the live estimate and reserves; conflicts are rejected", async ({ page, browser }) => {
  const owner = await newPage(browser);
  await login(owner, "owner");
  await owner.goto("/en/admin/equipment");
  await owner.getByLabel("Name", { exact: true }).fill(NAME);
  await owner.getByLabel("First unit code").fill(CODE);
  await owner.getByLabel("Daily rate (EUR)").first().fill("40.00");
  await owner.getByLabel("Deposit (EUR)").first().fill("150.00");
  await owner.getByLabel("Specifications (one per line)").fill("Power: 1 kW\nWeight: 12 kg");
  await owner.getByTestId("btn-create-equipment").click();
  await expect(owner.getByTestId("flash-ok")).toBeVisible();
  await expect(owner.getByTestId(`unit-${CODE}`)).toBeVisible();

  // Customer: the estimate follows the dates (3 days x 40.00 = 120.00, deposit 150.00).
  await page.goto(`/en/equipment/${NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
  await expect(page.getByText("1 kW")).toBeVisible();
  await page.getByLabel("First day").fill(addDays(10));
  await page.getByLabel("Last day").fill(addDays(12));
  await expect(page.getByTestId("est-days")).toHaveText("3");
  await expect(page.getByTestId("est-total")).toHaveText("€120.00");
  await expect(page.getByTestId("est-deposit")).toHaveText("€150.00");
  // 7 days get 10% off: 7 x 40.00 = 280.00 - 28.00 = 252.00
  await page.getByLabel("Last day").fill(addDays(16));
  await expect(page.getByTestId("est-discount")).toContainText("28.00");
  await expect(page.getByTestId("est-total")).toHaveText("€252.00");
  await page.getByLabel("Last day").fill(addDays(12));
  await page.getByLabel("Your name").fill("E2E Alice");
  await page.getByLabel("Email", { exact: true }).fill(`alice-${stamp}${emailDomain}`);
  await page.getByRole("button", { name: "Reserve now" }).click();
  await expect(page).toHaveURL(/\/en\/reservation\/[\w-]+\?new=1/);
  await expect(page.getByTestId("res-status")).toHaveText("Confirmed");
  await expect(page.getByTestId("res-total")).toHaveText("€120.00");
  await expect(page.locator("body")).toContainText(CODE);

  // A second customer cannot take the same unit on overlapping days; the calendar shows the day as full.
  const other = await newPage(browser);
  await reserveOnSite(other, 12, 13, "Bob");
  await expect(other.getByTestId("reserve-error")).toContainText("No unit is free");
  await other.reload();
  await expect(other.getByTestId(`day-${addDays(11)}`)).toHaveAttribute("data-free", "0");
  await expect(other.getByTestId(`day-${addDays(13)}`)).toHaveAttribute("data-free", "1");
  // Back-to-back is allowed.
  await reserveOnSite(other, 13, 14, "Bob");
  await expect(other).toHaveURL(/\/en\/reservation\//);
});

test("maintenance blocks: refused over a booking, accepted on free days and shown to customers", async ({ page, browser }) => {
  const desk = await newPage(browser);
  await login(desk, "desk");
  await desk.goto("/en/admin/equipment");
  const form = desk.getByRole("form", { name: new RegExp(`Maintenance blocks ${CODE}`) });
  await form.getByLabel("From").fill(addDays(11));
  await form.getByLabel("To").fill(addDays(11));
  await form.getByLabel("Reason").fill("Blade check");
  await desk.getByTestId(`btn-block-${CODE}`).click();
  await expect(desk.getByTestId("flash-error")).toContainText("conflicts with an existing reservation");
  const form2 = desk.getByRole("form", { name: new RegExp(`Maintenance blocks ${CODE}`) });
  await form2.getByLabel("From").fill(addDays(16));
  await form2.getByLabel("To").fill(addDays(17));
  await form2.getByLabel("Reason").fill("Annual service");
  await desk.getByTestId(`btn-block-${CODE}`).click();
  await expect(desk.getByTestId(`unit-${CODE}`).getByTestId("block-row")).toContainText("Annual service");
  await page.goto(`/en/equipment/${NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
  await expect(page.getByTestId(`day-${addDays(16)}`)).toHaveAttribute("data-free", "0");
  await desk.goto("/en/admin/calendar");
  await expect(desk.getByTestId(`cal-${CODE}`).locator('[data-cell="M"]').first()).toBeVisible();
  await expect(desk.getByTestId(`cal-${CODE}`).locator('[data-cell="R"]').first()).toBeVisible();
  // Remove the block again.
  await desk.goto("/en/admin/equipment");
  await desk.getByTestId(`unit-${CODE}`).getByRole("button", { name: "Remove" }).click();
  await expect(desk.getByTestId(`unit-${CODE}`).getByTestId("block-row")).toHaveCount(0);
});

test("cancellation: free when early, a fee when late; the unit is released", async ({ browser }) => {
  const page = await newPage(browser);
  await reserveOnSite(page, 40, 41, "Carol"); // total 80.00
  await expect(page.getByTestId("res-status")).toHaveText("Confirmed");
  await expect(page.locator("body")).toContainText("Free cancellation until");
  await page.getByTestId("cancel").click();
  await expect(page.getByTestId("res-status")).toHaveText("Cancelled");
  await expect(page.getByTestId("res-deposit")).toHaveText("Released in full");
  await reserveOnSite(page, 40, 41, "Carol"); // the same days are free again
  await expect(page.getByTestId("res-status")).toHaveText("Confirmed");

  // Late cancellation (starts tomorrow): 50% of 80.00 = 40.00.
  const t = await token(page);
  await shiftReservation(t, 1, 2);
  await page.reload();
  await expect(page.locator("body")).toContainText("fee of €40.00");
  await page.getByTestId("cancel").click();
  await expect(page.getByTestId("res-status")).toHaveText("Cancelled");
  await expect(page.locator("body")).toContainText("€40.00"); // cancellation fee row
});

test("check-out, return in good condition and release; damage and late fees from the deposit", async ({ page, browser }) => {
  const desk = await newPage(browser);
  await login(desk, "desk");

  // 1. Alice's reservation (days +10..+12) is moved to start today, as if time had passed.
  await reserveOnSite(page, 20, 22, "Dave");
  const t = await token(page);
  await desk.goto("/en/admin/reservations");
  expect(await desk.getByTestId("res-row").filter({ hasText: "E2E Dave" }).getByTestId("btn-checkout").count()).toBe(0);
  await shiftReservation(t, 0, 2);
  await desk.goto("/en/admin/reservations");
  const row = desk.getByTestId("res-row").filter({ hasText: "E2E Dave" });
  await row.getByTestId("btn-checkout").click();
  await expect(row.getByTestId("row-status")).toContainText("Checked out");

  // Still out: nobody else can book those days.
  const other = await newPage(browser);
  await reserveOnSite(other, 1, 1, "Erin");
  // (Erin's day +1 falls inside Dave's rental)
  await expect(other.getByTestId("reserve-error")).toContainText("No unit is free");

  // Good return releases the unit and refunds the whole deposit.
  await desk.goto("/en/admin/reservations");
  await desk.getByTestId("res-row").filter({ hasText: "E2E Dave" }).getByTestId("btn-return").click();
  await desk.getByLabel("Condition").selectOption("GOOD");
  await desk.getByTestId("btn-confirm-return").click();
  await expect(desk.getByTestId("flash-ok")).toContainText("Retained €0.00, refunded €150.00");
  await page.reload();
  await expect(page.getByTestId("res-status")).toHaveText("Returned");
  await expect(page.getByTestId("res-deposit")).toContainText("refunded €150.00");
  await reserveOnSite(other, 1, 1, "Erin"); // released for future rental
  await expect(other).toHaveURL(/\/en\/reservation\//);

  // 2. A rental that ended 2 days ago and is still out: overdue on the dashboard; minor damage + 2 late days.
  await reserveOnSite(page, 50, 51, "Frank");
  const t2 = await token(page);
  await shiftReservation(t2, -3, -2);
  await desk.goto("/en/admin/reservations");
  const row2 = desk.getByTestId("res-row").filter({ hasText: "E2E Frank" });
  await row2.getByTestId("btn-checkout").click();
  await desk.goto("/en/admin");
  await expect(desk.getByTestId("overdue-list")).toContainText("2 days late");
  await desk.goto("/en/admin/reservations");
  await desk.getByTestId("res-row").filter({ hasText: "E2E Frank" }).getByTestId("btn-return").click();
  await desk.getByLabel("Condition").selectOption("MINOR_DAMAGE");
  await desk.getByLabel("Damage charge (EUR)").fill("20");
  await desk.getByLabel("Notes (required for damage)").fill("Cracked handle");
  await desk.getByTestId("btn-confirm-return").click();
  // late fee 2 x 40.00 = 80.00 + damage 20.00 = 100.00 retained, 50.00 refunded
  await expect(desk.getByTestId("flash-ok")).toContainText("Retained €100.00, refunded €50.00, still due €0.00");
  await expect(desk.getByTestId("flash-ok")).toContainText("2 days late, late fee €80.00");
  await desk.goto("/en/admin/damage");
  await expect(desk.getByTestId("damage-row").filter({ hasText: "Cracked handle" })).toContainText("Minor damage");
});
