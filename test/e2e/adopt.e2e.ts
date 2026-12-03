import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { adoptPlan } from "../../src/core/adopt.ts";
import { Site } from "../../src/core/site.ts";
import { routes } from "../../src/routes/index.ts";
import { startServer } from "../../src/server.ts";
import shell from "../../src/ui/shell/index.html";

const source = Bun.argv[2] ?? join(import.meta.dir, "../../../../danielfreder.com/site");
const shots = Bun.argv[3] ?? join(tmpdir(), "pinedan-e2e");
const root = await mkdtemp(join(tmpdir(), "pinedan-site-"));
await cp(source, root, { recursive: true });
await Bun.$`git init -q && git add -A && git -c user.email=e2e@pinedan -c user.name=e2e commit -qm base`.cwd(root).quiet();
await mkdir(shots, { recursive: true });

const site = new Site(root);
const legacy = await site.read("web.html");
const planned = adoptPlan(legacy, { file: "web.html" });
const figures = legacy.match(/<figure class="link">/g)?.length ?? 0;
const server = startServer({ site, port: 0, shell, routes: routes(site) });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const frame = page.frameLocator("iframe");

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
  console.log(`ok - ${message}`);
}

try {
  await page.goto(`${server.url}__pinedan/?page=web.html`, { waitUntil: "domcontentloaded" });
  await frame.locator("body[data-pd]").waitFor();
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill("adopt");
  await page.keyboard.press("Enter");
  await page.locator(".palette.adopt").waitFor();
  check(planned.length >= 4 && (await page.locator(".adopt-step").count()) === planned.length, `the plan lists ${planned.length} steps for web.html`);
  await page.locator(".adopt-step summary").nth(2).click();
  await page.screenshot({ path: join(shots, "ui-adopt-plan.png") });
  await page.locator(".adopt-actions button.primary").click();
  await frame.locator(`nav[data-block="tabs"]`).waitFor();
  check((await site.read("web.html")).includes(`<a href="web.html" aria-current="page">web</a>`), "applying writes the adopted page");
  check(figures > 0 && (await frame.locator(`[data-block="image"]`).count()) === figures, `the reloaded page shows ${figures} image blocks`);
  await page.screenshot({ path: join(shots, "ui-adopt-applied.png") });
  await page.keyboard.press("Control+z");
  await frame.locator("nav ul").waitFor();
  check(!(await site.read("web.html")).includes("data-block"), "undo restores the legacy page");
  check(errors.length === 0, `no page errors (${errors.join("; ")})`);
} finally {
  await browser.close();
  server.stop(true);
}
