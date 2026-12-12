import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const url = process.argv[2] || "http://127.0.0.1:4173/golf-scorecard/";
const chrome = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const shots = "/opt/cursor/artifacts";
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const pageErrors = [];
const notFound = [];

function watch(page) {
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("response", (response) => {
    if (response.status() === 404) notFound.push(response.url());
  });
}

async function textContent(locator) {
  return locator.evaluate((element) => element.textContent?.trim() ?? "");
}

async function assertNoOverflow(page, label) {
  const result = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > width + 1 || rect.left < -1) {
        offenders.push({
          id: el.id,
          tag: el.tagName,
          className: String(el.className).slice(0, 80),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        });
      }
    }
    return {
      clientWidth: width,
      scrollWidth: document.documentElement.scrollWidth,
      offenders: offenders.slice(0, 8),
    };
  });
  if (result.scrollWidth > result.clientWidth + 1 || result.offenders.length) {
    throw new Error(`${label} overflow ${JSON.stringify(result)}`);
  }
}

async function click(page, selector, times = 1) {
  for (let i = 0; i < times; i += 1) await page.locator(selector).click();
}

const iphone = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await iphone.newPage();
watch(page);

await page.goto(url, { waitUntil: "networkidle" });
await page.locator("h1").waitFor();

const meta = await page.evaluate(() => ({
  capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content"),
  statusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content"),
  title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content"),
  viewport: document.querySelector('meta[name="viewport"]')?.getAttribute("content"),
  manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
  touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
}));
if (meta.capable !== "yes") throw new Error(`apple capable ${meta.capable}`);
if (meta.statusBar !== "default") throw new Error(`status bar ${meta.statusBar}`);
if (meta.title !== "Golf Scorecard") throw new Error(`apple title ${meta.title}`);
if (!meta.viewport?.includes("viewport-fit=cover")) throw new Error(`viewport ${meta.viewport}`);
if (!meta.manifest?.includes("manifest.webmanifest")) throw new Error(`manifest ${meta.manifest}`);
if (!meta.touch?.includes("apple-touch-icon.png")) throw new Error(`touch icon ${meta.touch}`);

const manifestResponse = await page.request.get(`${url}manifest.webmanifest`);
if (!manifestResponse.ok()) throw new Error(`manifest status ${manifestResponse.status()}`);
const manifest = await manifestResponse.json();
if (manifest.name !== "Golf Scorecard" || manifest.display !== "standalone") {
  throw new Error(`manifest json ${JSON.stringify(manifest)}`);
}
if (manifest.start_url !== "./" || manifest.scope !== "./") {
  throw new Error(`manifest scope ${manifest.start_url} ${manifest.scope}`);
}
for (const icon of manifest.icons) {
  if (icon.src.startsWith("/")) throw new Error(`absolute icon ${icon.src}`);
  const iconResponse = await page.request.get(new URL(icon.src, `${url}manifest.webmanifest`).href);
  if (!iconResponse.ok()) throw new Error(`icon ${icon.src} status ${iconResponse.status()}`);
}
const touch = await page.request.get(`${url}apple-touch-icon.png`);
if (!touch.ok()) throw new Error("apple touch icon missing");
const shell = await (await page.request.get(url)).text();
if (shell.includes('src="/') || shell.includes('href="/')) throw new Error(`root-absolute link in index.html`);
if (!shell.includes('src="./assets/app.js"') || !shell.includes('href="./assets/')) {
  throw new Error("built index is missing relative asset paths");
}
const swText = await (await page.request.get(`${url}sw.js`)).text();
if (!swText.includes('"./index.html"') || !swText.includes("./assets/app.js")) {
  throw new Error("service worker is not caching relative assets");
}
if (swText.includes('"/index.html"') || swText.includes('"/assets/') || swText.includes('"/sw.js"')) {
  throw new Error("service worker assumes the site root");
}
const appJs = await (await page.request.get(`${url}assets/app.js`)).text();
if (!appJs.includes('"./sw.js"') || appJs.includes('"/sw.js"')) {
  throw new Error("service worker is not registered with ./sw.js");
}

const fresh = await textContent(page.locator("#save-status"));
if (fresh !== "") throw new Error(`fresh status should be empty, got ${fresh}`);
await assertNoOverflow(page, "iphone empty");

const bodyText = await page.locator("body").innerText();
if (!bodyText.includes("Tap when trees, bushes, or a high bunker lip block a normal shot toward the green")) {
  throw new Error("missing punch-out helper");
}
if (!bodyText.includes("Physical swings before first green putt, including chips, fringe putts, and OB/re-tee swings")) {
  throw new Error("missing shots helper");
}

const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
if ((await page.locator("#round-date").inputValue()) !== today) {
  throw new Error(`date default ${(await page.locator("#round-date").inputValue())} != ${today}`);
}

await click(page, '[data-action="tee"][data-value="OB"]');
await click(page, '[data-action="ob-mode"][data-value="OB-retee"]');
if ((await textContent(page.locator("#tee-penalty"))) !== "Tee shot penalty: +1 (OB re-tee)") {
  throw new Error(await textContent(page.locator("#tee-penalty")));
}
await click(page, '[aria-label="Shots to green, add"]', 4);
await click(page, '[aria-label="Putts, add"]', 2);
await click(page, '[aria-label="Score, add"]');
if ((await textContent(page.locator("#score-value"))) !== "8") {
  throw new Error(`score ${await textContent(page.locator("#score-value"))}`);
}
if (!(await textContent(page.locator("#score-hint"))).includes("already in Shots to green")) {
  throw new Error("smart hint missing");
}
if (!(await page.locator("#score-warning").count())) throw new Error("mismatch warning missing");
if ((await textContent(page.locator("#save-status"))) !== "Saved") throw new Error("not saved");

const preview = await page.locator("#csv-preview").inputValue();
if (!preview.startsWith("date,course,tees,yards,hole,par,score,putts,shots_to_green,penalties,tee_shot,chips,fringe_putts,penalty_details,recovery,approach_miss\n")) {
  throw new Error("csv header mismatch");
}
if (!preview.includes("Pinewoods G&CC Baguio") || !preview.includes("tee:OB-retee")) {
  throw new Error("csv body mismatch");
}

await page.locator("#copy-round").click();
await page.waitForFunction(() => document.querySelector("#copy-round")?.textContent?.includes("Copied"));
const copied = await page.evaluate(() => navigator.clipboard.readText());
if (!copied.includes("tee:OB-retee")) throw new Error("clipboard missing round");

await click(page, '[data-action="add-penalty"]');
await click(page, '[data-action="approach"][data-value="left"]');
await assertNoOverflow(page, "iphone filled");
await page.screenshot({ path: `${shots}/golf-iphone.png`, fullPage: true });

await click(page, "#hole-2");
const stored = await page.evaluate(() => localStorage.getItem("drey-golf-scorecard-v1"));
if (!stored || !stored.includes("OB-retee")) throw new Error("localStorage missing draft");

await page.reload({ waitUntil: "networkidle" });
if ((await textContent(page.locator("#save-status"))) !== "Restored your in-progress round") {
  throw new Error(`restore status ${await textContent(page.locator("#save-status"))}`);
}
if ((await textContent(page.locator("#hole-0"))).includes("·")) throw new Error("hole 1 score was not restored");
if ((await page.locator("#hole-2").getAttribute("aria-current")) !== "true") {
  throw new Error("current hole was not restored");
}
if (!(await page.locator("#csv-preview").inputValue()).includes("tee:OB-retee")) {
  throw new Error("restored csv missing penalty");
}

await click(page, "#reset-btn");
if ((await textContent(page.locator("#reset-btn"))) !== "Tap again to reset") throw new Error("reset did not arm");
if (!(await page.locator("#cancel-reset").count())) throw new Error("cancel missing");
if (!(await page.evaluate(() => localStorage.getItem("drey-golf-scorecard-v1")))) {
  throw new Error("first reset wiped storage");
}
await click(page, "#cancel-reset");
if ((await textContent(page.locator("#reset-btn"))) !== "Reset") throw new Error("cancel did not restore reset");
if (await page.locator("#cancel-reset").count()) throw new Error("cancel stayed visible");
if (!(await page.evaluate(() => localStorage.getItem("drey-golf-scorecard-v1")))) {
  throw new Error("cancel cleared storage");
}

await click(page, "#reset-btn");
await page.waitForTimeout(4200);
if ((await textContent(page.locator("#reset-btn"))) !== "Reset") throw new Error("reset did not time out");
if (!(await page.evaluate(() => localStorage.getItem("drey-golf-scorecard-v1")))) {
  throw new Error("timeout cleared storage");
}

await click(page, "#reset-btn");
await page.waitForFunction(() => document.querySelector("#reset-btn")?.textContent?.includes("Tap again"));
await click(page, "#reset-btn");
if ((await textContent(page.locator("#save-status"))) !== "Form cleared") {
  throw new Error(`cleared status ${await textContent(page.locator("#save-status"))}`);
}
if (await page.evaluate(() => localStorage.getItem("drey-golf-scorecard-v1"))) {
  throw new Error("storage survived reset");
}
if (!(await textContent(page.locator("#hole-0"))).includes("·")) throw new Error("grid was not cleared");
await assertNoOverflow(page, "iphone cleared");
await iphone.close();

const desktop = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const desk = await desktop.newPage();
watch(desk);
await desk.goto(url, { waitUntil: "networkidle" });
await click(desk, '[data-action="tee"][data-value="F"]');
await click(desk, '[aria-label="Shots to green, add"]', 2);
await click(desk, '[aria-label="Putts, add"]', 2);
if ((await textContent(desk.locator("#score-value"))) !== "4") throw new Error("desktop score");
await assertNoOverflow(desk, "desktop");
await desk.screenshot({ path: `${shots}/golf-desktop.png`, fullPage: true });
await desktop.close();

const offlineContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
const offline = await offlineContext.newPage();
watch(offline);
await offline.goto(url, { waitUntil: "networkidle" });
await offline.waitForFunction(async () => {
  if (!("serviceWorker" in navigator)) return false;
  await navigator.serviceWorker.ready;
  return true;
});
await offline.reload({ waitUntil: "domcontentloaded" });
await offline.waitForFunction(() => navigator.serviceWorker.controller !== null);
const workerUrl = await offline.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? "");
if (!workerUrl.endsWith("/golf-scorecard/sw.js")) throw new Error(`worker url ${workerUrl}`);
await offlineContext.setOffline(true);
await offline.reload({ waitUntil: "domcontentloaded" });
await offline.locator("h1", { hasText: "Golf Scorecard" }).waitFor();
if ((await textContent(offline.locator("h1"))) !== "Golf Scorecard") throw new Error("offline shell missing");
await offlineContext.close();

await browser.close();
if (pageErrors.length) throw new Error(`page errors ${pageErrors.join(" | ")}`);
if (notFound.length) throw new Error(`404s ${notFound.join(" | ")}`);
console.log("Browser checks passed");
console.log(`iPhone screenshot ${shots}/golf-iphone.png`);
console.log(`Desktop screenshot ${shots}/golf-desktop.png`);
