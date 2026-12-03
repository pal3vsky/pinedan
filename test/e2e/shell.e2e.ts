import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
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
const server = startServer({ site, port: 0, shell, routes: routes(site) });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
  console.log(`ok - ${message}`);
}

async function shot(name: string, target: Page = page) {
  await target.screenshot({ path: join(shots, `${name}.png`) });
}

async function frameStyle() {
  return page.locator("iframe").evaluate((element: HTMLIFrameElement) => ({ width: element.style.width, height: element.style.height, transform: element.style.transform }));
}

async function crumbs() {
  return (await page.locator(".crumbs button").allTextContents()).join(" › ");
}

const frame = page.frameLocator("iframe");

try {
  await page.goto(`${server.url}__pinedan/`);
  await frame.locator("body[data-pd]").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("select option").length > 0);
  await shot("01-initial");
  check((await page.locator(".size").textContent())?.endsWith("100%"), "responsive preset fills the stage at 100%");

  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").waitFor();
  await page.keyboard.type("laptop");
  await shot("02-palette");
  await page.keyboard.press("Enter");
  check(!(await page.locator(".palette").count()), "palette closes after running a command");
  const laptop = await frameStyle();
  check(laptop.width === "1366px" && laptop.height === "768px", "laptop command sizes the iframe to 1366×768");
  check((await page.locator(".size").textContent())?.startsWith("1366 × 768"), "status shows the preset size");
  check(await frame.locator("body").evaluate(() => innerWidth === 1366), "iframe viewport is the true preset width");
  await shot("03-laptop");

  await page.keyboard.press("2");
  const desktop = await frameStyle();
  check(desktop.width === "1920px" && desktop.transform.startsWith("scale(0."), "desktop preset is scaled down to fit");
  const zoom = Number((await page.locator(".size").textContent())!.match(/(\d+)%/)![1]);
  check(zoom < 100, `desktop zoom is ${zoom}%`);
  const box = (await page.locator(".viewport").boundingBox())!;
  const stage = (await page.locator(".stage").boundingBox())!;
  check(box.width <= stage.width && box.height <= stage.height, "scaled desktop fits inside the stage");
  await shot("04-desktop");

  await page.keyboard.press("4");
  check((await frameStyle()).width === "390px", "key 4 switches to iPhone 16e");

  const paragraph = frame.locator("main p, body p").first();
  await paragraph.click();
  const trail = await crumbs();
  check(trail.startsWith("body") && /(p|div|text)$/.test(trail), `breadcrumb after click is "${trail}"`);
  check(await paragraph.evaluate((element) => element.closest("[data-pd-selected]")?.contains(element)), "clicked text block carries the selected ring");
  await shot("05-iphone-selected");

  await page.keyboard.press("Escape");
  check(await paragraph.evaluate((element) => !(element as HTMLElement).isContentEditable && !!element.closest("[data-pd-selected]")), "selection survives the end of inline editing");
  await page.keyboard.press("Escape");
  const parent = await crumbs();
  check(parent.split(" › ").length === trail.split(" › ").length - 1, `Esc selects the parent: "${parent}"`);

  await page.locator(".crumbs button").first().click();
  check((await crumbs()) === "body", "clicking a crumb selects that ancestor");
  await frame.locator("body").press("Escape");
  check(!(await page.locator(".crumbs button").count()), "Esc on body deselects");

  await paragraph.click();
  await frame.locator("body").press("Control+k");
  await page.locator(".palette-input").waitFor();
  check(true, "Ctrl+K opens the palette from inside the iframe");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Shift+?");
  await page.locator(".palette-heading").waitFor();
  await shot("06-shortcuts");
  await page.keyboard.press("Escape");

  await page.keyboard.press("1");
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").waitFor();
  await page.keyboard.type("bio");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.search.includes("bio"));
  await frame.locator("body[data-pd]").waitFor();
  check((await page.locator("select").inputValue()) === "bio--contact.html", "go-to-page command opens the page");

  await page.emulateMedia({ colorScheme: "dark" });
  await frame.locator("main p, body p").first().click();
  await page.keyboard.press("Escape");
  await shot("07-dark-selected");
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").waitFor();
  await shot("08-dark-palette");
  await page.keyboard.press("Escape");

  const edited = frame.locator("main p, body p").first();
  await edited.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await edited.evaluate((element) => (element.closest("[contenteditable]") as HTMLElement).blur());
  await page.locator('button[aria-label="Changes"] .badge').waitFor();
  check((await Bun.file(join(root, "bio--contact.html")).text()).includes(" edited"), "inline edit saves to the file");
  check(await edited.evaluate((element) => !!element.closest("[data-pd-selected]")), "selection survives saving an edit");
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").waitFor();
  await page.keyboard.type("changes");
  await page.keyboard.press("Enter");
  await page.locator(".diff .add").first().waitFor();
  await shot("09-dark-diff");
  await page.keyboard.press("Control+z");
  await page.locator('button[aria-label="Changes"] .badge').waitFor({ state: "detached" });
  check(!(await Bun.file(join(root, "bio--contact.html")).text()).includes(" edited"), "Ctrl+Z outside an edit undoes the save");

  await page.keyboard.press("e");
  check(await page.locator('button[aria-label^="Browse"][aria-pressed="true"]').count(), "e switches to browse mode");
  await frame.locator("a[href]").first().click();
  await page.waitForFunction(() => !location.search.includes("bio"));
  check(true, "links navigate in browse mode");

  check(!errors.length, `no page errors ${errors.join("; ")}`);
  console.log(`screenshots in ${shots}`);
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await browser.close();
  server.stop(true);
}
