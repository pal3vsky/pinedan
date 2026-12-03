import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type FrameLocator, type Locator } from "playwright-core";
import { Site } from "../../src/core/site.ts";
import { blankSite } from "../../src/kit/templates.ts";
import { routes as layoutRoutes } from "../../src/routes/layout.ts";
import { routes as mediaRoutes } from "../../src/routes/media.ts";
import { routes as structureRoutes } from "../../src/routes/structure.ts";
import { startServer } from "../../src/server.ts";
import shell from "../../src/ui/shell/index.html";

const danSite = Bun.argv[2] || join(Bun.env.HOME ?? "", "dev/friends/danielfreder.com/site");
const shots = Bun.argv[3] || join(tmpdir(), "pinedan-structure-e2e");
const root = await mkdtemp(join(tmpdir(), "pinedan-structure-"));
for (const [name, content] of Object.entries(await blankSite("Dan Freder"))) await Bun.write(join(root, name), content);
await cp(join(danSite, "benslop/work/pax.html"), join(root, "benslop/work/pax.html"));
await cp(join(danSite, "benslop/style.css"), join(root, "benslop/style.css"));
await cp(join(danSite, "images/pax"), join(root, "images/pax"), { recursive: true });
await Bun.$`git init -q && git add -A && git -c user.email=e2e@pinedan -c user.name=e2e commit -qm base`.cwd(root).quiet();
await mkdir(shots, { recursive: true });

const site = new Site(root);
const server = startServer({ site, port: 0, shell, routes: { ...mediaRoutes(site), ...structureRoutes(site), ...layoutRoutes(site) } });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const frame: FrameLocator = page.frameLocator("iframe");

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`not ok - ${message}`);
  console.log(`ok - ${message}`);
}

async function shot(name: string) {
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(shots, `${name}.png`) });
}

function file(name = "index.html"): Promise<string> {
  return Bun.file(join(root, name)).text();
}

async function settled(change: () => Promise<unknown>) {
  const before = await page.locator("iframe").evaluate((element: HTMLIFrameElement) => element.contentDocument!.documentElement.dataset.pdHash);
  await change();
  await page.waitForFunction(
    (hash) => {
      const document = document_();
      return !!document && document.readyState === "complete" && document.documentElement.dataset.pdHash !== hash && !!document.querySelector("body[data-pd]");
      function document_() {
        return (window.document.querySelector("iframe") as HTMLIFrameElement).contentDocument;
      }
    },
    before,
  );
  await page.waitForTimeout(200);
}

async function frameBox(locator: Locator) {
  const outer = (await page.locator("iframe").boundingBox())!;
  const zoom = await page.locator("iframe").evaluate((element: HTMLIFrameElement) => element.getBoundingClientRect().width / element.offsetWidth);
  const inner = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });
  return { x: outer.x + inner.x * zoom, y: outer.y + inner.y * zoom, width: inner.width * zoom, height: inner.height * zoom };
}

async function selectBlock(locator: Locator) {
  await locator.click();
  await page.keyboard.press("Escape");
}

async function crumbs() {
  return (await page.locator(".crumbs button").allTextContents()).join(" › ");
}

function order(html: string, ...needles: string[]): boolean {
  const at = needles.map((needle) => html.indexOf(needle));
  return at.every((index, i) => index >= 0 && (i === 0 || index > at[i - 1]!));
}

try {
  await page.goto(`${server.url}__pinedan/`);
  await frame.locator("body[data-pd]").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("select option").length > 0);
  await shot("01-blank");

  const welcome = frame.locator('main [data-block="text"]').first();
  await welcome.hover();
  await page.locator(".gap.flow .gap-add").last().waitFor();
  await shot("02-hover-gaps");
  await page.locator(".gap.flow .gap-add").last().click();
  await page.locator(".insert-menu").waitFor();
  await shot("03-insert-menu");
  await page.locator('.insert-item[data-type="grid"]').click();
  await page.locator('.grid-picker-cell[data-size="3x2"]').hover();
  await shot("04-grid-picker");
  await settled(() => page.locator('.grid-picker-cell[data-size="3x2"]').click());
  let html = await file();
  check(html.includes('<div data-block="grid" data-cols="3">'), "inserting a 3 × 2 grid writes data-cols=3");
  check((html.match(/<div data-block="cell"><\/div>/g) ?? []).length === 6, "the grid has six empty cells");
  check((await crumbs()).endsWith("grid"), "the new grid is selected after the reload");
  await shot("05-grid-inserted");

  for (const index of [0, 1]) {
    const cell = frame.locator('[data-block="cell"]').nth(index);
    const box = await frameBox(cell);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const plus = page.locator(".gap.flow .gap-add").filter({ visible: true });
    const target = await plus.evaluateAll(
      (buttons, point) => buttons.findIndex((button) => {
        const rect = button.getBoundingClientRect();
        return Math.abs(rect.x + rect.width / 2 - point.x) < 4 && Math.abs(rect.y + rect.height / 2 - point.y) < 4;
      }),
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    check(target >= 0, `cell ${index + 1} shows a centered + button`);
    await plus.nth(target).click();
    await settled(() => page.locator('.insert-item[data-type="text"]').click());
  }
  html = await file();
  check((html.match(/<div data-block="text"><p>New text<\/p><\/div>/g) ?? []).length === 2, "two text blocks were inserted into cells");
  check(html.includes('      <div data-block="cell">\n        <div data-block="text"><p>New text</p></div>\n      </div>'), "text lands indented on its own line inside the cell");
  await shot("06-text-in-cells");

  async function openCellMenu(index: number) {
    const cell = frame.locator('[data-block="cell"]').nth(index);
    const box = await frameBox(cell);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 1);
    const plus = page.locator(".gap.flow .gap-add");
    const at = await plus.evaluateAll(
      (buttons, point) => buttons.findIndex((button) => {
        const rect = button.getBoundingClientRect();
        return Math.abs(rect.x + rect.width / 2 - point.x) < 4 && Math.abs(rect.y + rect.height / 2 - point.y) < 4;
      }),
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    await plus.nth(at).click();
    await page.locator(".insert-menu").waitFor();
  }

  await openCellMenu(2);
  const chooser = page.waitForEvent("filechooser");
  await page.locator('.insert-item[data-type="image"]').click();
  await settled(async () => (await chooser).setFiles(join(root, "images/pax/pax-2022-02-05-06169-rthibodeau.jpg")));
  html = await file();
  const uploaded = /<figure data-block="image"><img src="([^"]+)" alt="pax 2022 02 05 06169 rthibodeau" loading="lazy"><\/figure>/.exec(html);
  check(uploaded && (await Bun.file(join(root, uploaded[1]!)).exists()), `uploading an image inserts an image block: ${uploaded?.[1]}`);

  await openCellMenu(3);
  await page.locator('.insert-item[data-type="embed"]').click();
  await page.locator(".insert-embed input").fill("https://youtu.be/dQw4w9WgXcQ");
  await shot("06b-embed");
  await settled(() => page.keyboard.press("Enter"));
  check((await file()).includes('data-src="https://youtu.be/dQw4w9WgXcQ"'), "pasting a YouTube link inserts an embed block");
  await shot("06c-media-in-cells");

  await frame.locator('[data-block="cell"] [data-block="image"] img').click({ button: "right" });
  await page.locator(".context-menu").waitFor();
  check((await page.locator(".context-title").textContent()) === "image", "right-click opens the image's menu");
  await shot("06d-context-menu");
  await page.locator('.context-menu .insert-item:has-text("Move to")').click();
  await page.locator(".pick-banner").waitFor();
  const destination = await frameBox(frame.locator('[data-block="cell"] [data-block="text"]').nth(1));
  await page.mouse.move(destination.x + 20, destination.y + destination.height - 2);
  await page.locator(".drop-line").waitFor();
  await shot("06e-move-to");
  await settled(() => page.mouse.click(destination.x + 20, destination.y + destination.height - 2));
  html = await file();
  check(/<div data-block="cell">\n\s+<div data-block="text"><p>New text<\/p><\/div>\n\s+<figure data-block="image">/.test(html), "Move to puts the image into the clicked cell");
  check(!(await page.locator(".pick-banner").count()), "the move ends pick mode");
  await shot("06f-moved-image");

  await selectBlock(frame.locator('[data-block="cell"] [data-block="text"] p').first());
  await page.locator(".actionbar").waitFor();
  check((await page.locator(".act-label").textContent()) === "text", "the action bar acts on the text block around the paragraph");
  await shot("07-actionbar");
  await settled(() => page.locator('.actionbar button[aria-label="Align center"]').click());
  html = await file();
  check(html.includes('<div data-block="text" data-align="center"><p>New text</p></div>'), "align center writes data-align on the text block");
  check(await page.locator('.actionbar button[aria-label="Align center"][aria-pressed="true"]').count(), "align center shows as on after the reload");
  await shot("08-aligned");

  await selectBlock(frame.locator('main [data-block="text"] h1'));
  await settled(() => page.keyboard.press("Alt+ArrowDown"));
  html = await file();
  check(order(html, 'data-block="grid"', "<h1>Welcome</h1>"), "Alt+ArrowDown moves the heading below the grid");
  check((await page.locator(".act-label").textContent()) === "text" && (await crumbs()).endsWith("text"), "the moved block stays selected");
  await shot("09-moved");

  const source = frame.locator('main [data-block="text"]', { hasText: "Welcome" });
  const grid = frame.locator('[data-block="grid"]');
  const from = await frameBox(source);
  const to = await frameBox(grid);
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + from.height / 2 - 10, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y - 8, { steps: 8 });
  await page.locator(".drop-line").waitFor();
  await shot("10-dragging");
  await settled(() => page.mouse.up());
  html = await file();
  check(order(html, "<h1>Welcome</h1>", 'data-block="grid"'), "dragging the heading above the grid moves it back");
  await shot("11-dropped");

  const grip = page.locator(".header-grip");
  const handle = (await grip.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 40, { steps: 5 });
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 80, { steps: 5 });
  await page.locator(".header-size").waitFor();
  await shot("12-header-drag");
  await settled(() => page.mouse.up());
  html = await file();
  const height = Number(/--band-h: (\d+)px/.exec(html)?.[1]);
  check(height > 180 && height < 220, `dragging the header handle commits --band-h: ${height}px`);
  await shot("13-header-resized");

  await selectBlock(frame.locator('[data-block="cell"] [data-block="text"] p').nth(1));
  await settled(() => page.keyboard.press("Delete"));
  html = await file();
  check((html.match(/<p>New text<\/p>/g) ?? []).length === 1, "Delete removes the selected block");
  await page.locator(".notice").waitFor();
  await shot("14-deleted");
  await settled(() => page.locator(".notice-undo").click());
  html = await file();
  check((html.match(/<p>New text<\/p>/g) ?? []).length === 2, "Undo in the toast restores the block");
  check((await crumbs()).endsWith("text"), `the restored block is selected: ${await crumbs()}`);
  await shot("15-undone");

  await selectBlock(frame.locator('[data-block="cell"] [data-block="text"] p').first());
  await page.locator('.actionbar button[aria-label="Select parent"]').click();
  await page.locator('.actionbar button[aria-label="Select parent"]').click();
  check((await crumbs()).endsWith("grid"), "select parent twice reaches the grid");
  await page.locator('.actionbar button[aria-label="Grid size"]').click();
  await page.locator(".insert-menu.resize").waitFor();
  await page.locator('.grid-picker-cell[data-size="2x2"]').hover();
  await shot("16-grid-resize");
  await settled(() => page.locator('.grid-picker-cell[data-size="2x2"]').click());
  html = await file();
  check(html.includes('data-cols="2"') && (html.match(/data-block="cell"/g) ?? []).length === 4, "resizing to 2 × 2 keeps four cells");
  await page.locator('.actionbar button[aria-label="Grid size"]').click();
  await page.locator('.grid-picker-cell[data-size="1x1"]').click();
  await page.locator(".toast.error").waitFor();
  check((await page.locator(".toast.error").textContent())?.includes("Empty the last cells"), "shrinking over content is refused");
  check((await file()).includes('data-cols="2"'), "the refused resize leaves the file alone");

  await selectBlock(frame.locator('main [data-block="text"] h1'));
  await page.locator('.actionbar button[aria-label="Select parent"]').click();
  check((await page.locator(".act-label").textContent()) === "section", "select parent from the heading reaches the section band");
  await settled(() => page.locator('.actionbar button[aria-label="Large spacing"]').click());
  check((await file()).includes('<section data-block="band" data-space="l">'), "spacing L writes data-space on the band");
  await shot("17-spacing");

  await selectBlock(frame.locator('[data-block="cell"] [data-block="text"] p').first());
  await page.keyboard.press("2");
  await page.waitForTimeout(300);
  const scaled = await frameBox(frame.locator('[data-block="cell"] [data-block="text"]').first());
  const bar = (await page.locator(".actionbar").boundingBox())!;
  check(Math.abs(bar.x + bar.width - (scaled.x + scaled.width)) < 4 && bar.y < scaled.y, "the action bar follows the selection in a scaled preset");
  await shot("18-desktop-scaled");
  await page.keyboard.press("1");

  const sections = (await file()).match(/<section data-block="band"/g)!.length;
  const main = await frame.locator("main").getAttribute("data-pd");
  await frame.locator("footer").hover();
  await settled(() => page.locator(`.gap.section .gap-add[data-slot="${main}:${sections}"]`).click());
  html = await file();
  check(html.match(/<section data-block="band"/g)!.length === sections + 1 && order(html, "<h1>Welcome</h1>", "<h2>New section</h2>"), "the lower section button adds a section below");
  check((await page.locator(".act-label").textContent()) === "section", "the new section is selected");
  await settled(() => page.keyboard.press("Alt+ArrowUp"));
  html = await file();
  check(order(html, "<header", "<h2>New section</h2>", "<h1>Welcome</h1>", "</main>", "<footer"), "Alt+ArrowUp moves a whole section up");
  await page.keyboard.press("Escape");
  check((await crumbs()) === "body › main", "Esc from a section selects main");
  await page.keyboard.press("Alt+ArrowUp");
  await page.locator(".toast.error").waitFor();
  check((await page.locator(".toast.error").textContent()) === "The main stays in place" && (await file()) === html, "main cannot be moved");
  await shot("18b-section-moved");

  await page.locator("select").selectOption("benslop/work/pax.html");
  await frame.locator("body[data-pd]").waitFor();
  await page.waitForTimeout(300);
  check(!(await page.locator(".gap").count()), "legacy pages show no insert buttons");
  await selectBlock(frame.locator("article p.meta"));
  await page.locator(".actionbar").waitFor();
  const actions = await page.locator(".actionbar button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  check(!actions.includes("Insert below") && actions.includes("Align center") && actions.includes("Duplicate"), `legacy actions: ${actions.join(", ")}`);
  await shot("19-legacy");
  await settled(() => page.locator('.actionbar button[aria-label="Align center"]').click());
  check((await file("benslop/work/pax.html")).includes('<p class="meta" style="text-align: center">2022</p>'), "aligning raw markup writes an inline text-align");
  await settled(() => page.keyboard.press("Alt+ArrowUp"));
  check(order(await file("benslop/work/pax.html"), '<p class="meta"', "<h1>PAX</h1>"), "Alt+ArrowUp moves raw markup up");
  await settled(() => page.keyboard.press("d"));
  check(((await file("benslop/work/pax.html")).match(/<p class="meta"/g) ?? []).length === 2, "d duplicates raw markup");
  await shot("20-legacy-edited");

  await frame.locator(".grid img").nth(2).click({ button: "right" });
  await page.locator(".context-menu").waitFor();
  check((await page.locator(".context-title").textContent()) === "image", "right-click on an old-style image targets its link as an image");
  await page.keyboard.press("Escape");
  check(!(await page.locator(".context-menu").count()), "Esc closes the menu");
  await page.keyboard.press("m");
  await page.locator(".pick-banner").waitFor();
  const heading = await frameBox(frame.locator("article h1"));
  await settled(() => page.mouse.click(heading.x + 10, heading.y + 2));
  check(order(await file("benslop/work/pax.html"), "06203-rthibodeau.jpg", "<h1>PAX</h1>"), "M then a click moves an old-style image out of its grid");
  await shot("21-legacy-image-moved");

  const diff = await site.diff();
  await Bun.write(join(shots, "changes.diff"), diff);
  check(!errors.length, `no page errors ${errors.join("; ")}`);
  console.log(`screenshots in ${shots}`);
} catch (error) {
  await page.screenshot({ path: join(shots, "failure.png") });
  throw error;
} finally {
  await browser.close();
  server.stop(true);
}
