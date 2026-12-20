/* End-to-end check against a running CounterLab (local or deployed).
 * Usage: node scripts/e2e.cjs [baseUrl]   (needs Playwright + Chromium; makes real Monid/Gateway calls via the app)
 */
const { chromium, devices } = require("playwright");
const fs = require("fs");
const BASE = process.argv[2] || "http://localhost:3000";
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

async function buildSample(page, label) {
  await page.getByRole("button", { name: new RegExp(label) }).click();
  await page.waitForSelector(".cl-lab", { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector(".cl-live-dot.is-on") && document.querySelector(".cl-trail"), null, { timeout: 120000 });
}

async function axe(page, label) {
  await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async () => {
    const out = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
    return out.violations.map((v) => `${v.id}(${v.nodes.length})`);
  });
  check(`axe WCAG 2 A/AA: ${label}`, r.length === 0, r.join(", "));
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !/ytimg|ERR_TUNNEL|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  let api = 0;
  page.on("request", (r) => r.url().includes("/api/") && api++);

  await page.goto(BASE);
  await axe(page, "landing");

  // ---- Monty Hall
  await buildSample(page, "Monty Hall");
  const t0 = api;
  const frac = async () => (await page.locator(".cl-cases-frac").first().innerText()).replace(/\s+/g, " ");
  check("six cases: knowing host shows 4 of 6", /4 of 6/.test(await frac()), await frac());
  check("six cases rendered", (await page.locator(".cl-case").count()) === 6);
  await page.getByRole("radio", { name: "Host guesses" }).first().click();
  await page.waitForTimeout(300);
  check("six cases: guessing host shows 2 of 4", /2 of 4/.test(await frac()), await frac());
  check("two cases voided", (await page.locator(".cl-case.is-void").count()) === 2);
  const resultsText = await page.locator(".cl-results").first().innerText();
  check("random host simulation 360/695 vs 335/695 (seed 42)", /360\s*\/\s*695/.test(resultsText) && /335\s*\/\s*695/.test(resultsText));
  check("assumption marked changed by you", (await page.getByText("Changed by you").count()) >= 1);
  await page.getByRole("radio", { name: "Host knows" }).first().click();
  await page.waitForTimeout(300);
  check("reversible: back to 4 of 6", /4 of 6/.test(await frac()));
  const r2 = await page.locator(".cl-results").first().innerText();
  check("knowing host 339/1,000 vs 661/1,000", /339\s*\/\s*1,000/.test(r2) && /661\s*\/\s*1,000/.test(r2));
  // keyboard: focus a case and open it with Enter
  await page.locator(".cl-case").nth(2).focus();
  await page.keyboard.press("Enter");
  check("case inspect via keyboard", /Case 3\./.test(await page.locator(".cl-cases-note").first().innerText()));
  check("provenance: stated-in-video assumptions", (await page.getByText("Stated in the video").count()) >= 1);
  await page.locator(".cl-trail > summary").click();
  const trail = await page.locator(".cl-trail").innerText();
  check("evidence trail lists 3 Monid endpoints", ["/free/youtube/video", "/free/youtube/transcript", "/free/youtube/comments"].every((e) => trail.includes(e)));
  check("evidence trail shows run ids", (await page.locator(".cl-runid").count()) >= 2);
  check("no API calls after interactions (Monty)", api === t0, `${api - t0} extra`);
  await axe(page, "Monty Hall lab");

  // ---- Projectile
  await page.getByRole("button", { name: "New lab" }).click();
  await buildSample(page, "Projectile");
  const t1 = api;
  const setNum = async (label, v) => {
    const box = page.getByRole("spinbutton", { name: new RegExp(label, "i") }).first();
    await box.fill(String(v));
    await page.waitForTimeout(150);
  };
  await setNum("height", 30);
  await setNum("speed", 20);
  await setNum("angle", 45);
  const ins = await page.locator(".cl-pinsight").first().innerText();
  check("projectile best angle 32.5° at h=30, v=20", /32\.5°/.test(ins), ins.replace(/\s+/g, " ").slice(0, 90));
  check("no API calls after interactions (projectile)", api === t1, `${api - t1} extra`);
  await axe(page, "projectile lab");

  check("no console errors", errors.length === 0, errors.slice(0, 2).join(" | "));

  // ---- Mobile
  const m = await browser.newContext({ ...devices["iPhone 13"] });
  const mp = await m.newPage();
  await mp.goto(BASE);
  await buildSample(mp, "Monty Hall");
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile: no horizontal overflow", overflow <= 0, `${overflow}px`);
  await mp.getByRole("radio", { name: "Host guesses" }).first().tap();
  await mp.waitForTimeout(300);
  check("mobile: tap flips six cases", /2 of 4/.test((await mp.locator(".cl-cases-frac").first().innerText()).replace(/\s+/g, " ")));
  await mp.screenshot({ path: process.env.SHOT || "/tmp/counterlab-mobile.png", fullPage: false });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
