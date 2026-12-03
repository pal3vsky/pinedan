import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { Site } from "../../src/core/site.ts";
import { createSite } from "../../src/kit/scaffold.ts";
import { routes } from "../../src/routes/index.ts";
import { startServer } from "../../src/server.ts";
import shell from "../../src/ui/shell/index.html";

const shots = Bun.argv[2] ?? join(tmpdir(), "pinedan-e2e");
const root = await mkdtemp(join(tmpdir(), "pinedan-theme-"));
await createSite(join(root, "site"), "Theme Test");
const dir = join(root, "site");
await Bun.$`git add -A && git -c user.email=e2e@pinedan -c user.name=e2e commit -qm base`.cwd(dir).quiet();
await mkdir(shots, { recursive: true });

const site = new Site(dir);
const server = startServer({ site, port: 0, shell, routes: routes(site) });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const frame = page.frameLocator("iframe");
const body = frame.locator("body[data-pd]");

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
  console.log(`ok - ${message}`);
}

const computed = (property: string, selector = "body") => frame.locator(selector).first().evaluate((element, name) => getComputedStyle(element).getPropertyValue(name).trim(), property);

try {
  await page.goto(`${server.url}__pinedan/`);
  await body.waitFor();
  const accentBefore = await computed("color", `[data-block="tabs"] a`);
  const fontBefore = await computed("font-family");
  await page.locator(`button[aria-label="Theme"]`).click();
  await page.locator(".theme-panel input[data-token='--color-accent']").waitFor();
  await page.screenshot({ path: join(shots, "theme-open.png") });

  await page.locator(".theme-panel input[data-token='--color-accent']").evaluate((input: HTMLInputElement) => {
    input.value = "#d9480f";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await frame.locator(`link[href*="theme.css?v=1"]`).waitFor({ state: "attached" });
  await page.waitForFunction(() => !document.querySelector("iframe")!.contentDocument!.documentElement.hasAttribute("style"));
  check((await site.read("theme.css")).includes("--color-accent: #d9480f;"), "the accent colour is written to theme.css");
  const accentAfter = await computed("color", `[data-block="tabs"] a`);
  check(accentAfter !== accentBefore && accentAfter === "rgb(217, 72, 15)", `the iframe shows the new accent without reloading (${accentBefore} -> ${accentAfter})`);

  await page.locator(".theme-panel select[data-token='--font-body']").selectOption("Lora");
  await frame.locator(`link[href*="theme.css?v=2"]`).waitFor({ state: "attached" });
  const css = await site.read("theme.css");
  check(css.startsWith(`@import url("https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap");\n\n:root {`), "the Google font import goes first");
  check(css.includes(`--font-body: "Lora", serif;`), "the body font token points at Lora");
  await page.waitForFunction(() => getComputedStyle(document.querySelector("iframe")!.contentDocument!.body).fontFamily.includes("Lora"));
  const fontAfter = await computed("font-family");
  check(fontAfter !== fontBefore, `the iframe body font changed (${fontBefore} -> ${fontAfter})`);
  const loaded = await frame.locator("body").evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check(`16px "Lora"`);
  });
  check(loaded, "Lora is loaded in the iframe");

  await page.locator(".theme-panel input[data-token='--max-width']").fill("800");
  await page.locator(".theme-panel input[data-token='--max-width']").press("Enter");
  await frame.locator(`link[href*="theme.css?v=3"]`).waitFor({ state: "attached" });
  check((await site.read("theme.css")).includes("--max-width: 800px;"), "the page width is written");
  await page.locator(".theme-segments button", { hasText: "Roomy" }).click();
  await frame.locator(`link[href*="theme.css?v=4"]`).waitFor({ state: "attached" });
  check((await site.read("theme.css")).includes("--space-6: clamp(72px, 11vw, 140px);"), "the roomy spacing scale is written");
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, "theme-changed.png") });

  const diff = await site.diff();
  console.log(diff);
  const lines = diff.split("\n");
  check(lines.filter((line) => /^-[^-]/.test(line)).length === 3 && lines.filter((line) => /^\+[^+]/.test(line)).length === 10, "theme.css diff removes 3 lines and adds 10, nothing else");
  check(!diff.includes("index.html"), "no page was touched");

  await page.keyboard.press("Control+z");
  await page.locator(".theme-segments button.on", { hasText: "Normal" }).waitFor();
  await body.waitFor();
  check(!(await site.read("theme.css")).includes("--space-6"), "undo takes back the spacing change");
  check(true, "the open panel shows the undone spacing");
  await page.keyboard.press("Escape");
  check((await page.locator(".theme-panel").count()) === 0, "Esc closes the panel");

  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill("theme");
  await page.keyboard.press("Enter");
  await page.locator(".theme-panel").waitFor();
  await page.locator(".theme-segments button.on", { hasText: "Normal" }).waitFor();
  check(true, "the palette command opens the theme panel with the undone spacing");
  await page.screenshot({ path: join(shots, "theme-palette.png") });
  check(errors.length === 0, `no page errors (${errors.join("; ")})`);
} finally {
  await browser.close();
  server.stop(true);
}
