import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Frame, type Page } from "playwright-core";
import { Site } from "../../src/core/site.ts";
import { annotate } from "../../src/core/source.ts";
import { routes } from "../../src/routes/richtext.ts";

const source = Bun.argv[2] ?? `${Bun.env.HOME}/dev/friends/danielfreder.com/site`;
const shots = Bun.argv[3] ?? join(tmpdir(), "pinedan-m3");
const root = await mkdtemp(join(tmpdir(), "pinedan-e2e-"));
await cp(source, root, { recursive: true });
const site = new Site(root);
const original = await site.read("index.html");

const build = await Bun.build({ entrypoints: [`${import.meta.dir}/richtext.harness.ts`], target: "browser" });
if (!build.success) throw new AggregateError(build.logs, "harness build failed");
const bundle = await build.outputs[0]!.text();

const shell = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font:14px system-ui;background:#e5e7eb}header{height:48px;display:flex;align-items:center;padding:0 16px;background:#111827;color:#fff}
iframe{display:block;margin:24px auto;width:1200px;height:760px;border:1px solid #9ca3af;background:#fff}
</style></head><body><header>pinedan m3 harness</header><iframe src="/index.html"></iframe><script type="module" src="/harness.js"></script></body></html>`;

const server = Bun.serve({
  port: 0,
  routes: {
    ...routes(site),
    "/harness/": () => new Response(shell, { headers: { "content-type": "text/html" } }),
    "/harness.js": () => new Response(bundle, { headers: { "content-type": "text/javascript" } }),
  },
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    if (path.endsWith(".html")) return new Response(annotate(await site.read(path)), { headers: { "content-type": "text/html; charset=utf-8" } });
    const file = Bun.file(site.resolve(path));
    return (await file.exists()) ? new Response(file) : new Response("not found", { status: 404 });
  },
});

const failures: string[] = [];
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures.push(name);
}

function changedLines(before: string, after: string): string[] {
  const a = before.split("\n");
  return after.split("\n").filter((line, index) => line !== a[index]);
}

const browser = await chromium.launch({ channel: "chrome" });
const page: Page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));

async function load(): Promise<Frame> {
  await page.goto(`${server.url}harness/`);
  const frame = page.frames().find((candidate) => candidate.url().endsWith("/index.html"))!;
  await frame.waitForLoadState();
  await page.waitForFunction(() => "pinedanLog" in window);
  return frame;
}

async function settle() {
  await page.waitForTimeout(250);
}

async function shot(name: string) {
  await page.screenshot({ path: join(shots, `${name}.png`) });
}

const log = () => page.evaluate(() => (window as any).pinedanLog as { kind: string; detail?: any }[]);
const paragraph = (frame: Frame, text: string) => frame.locator("p", { hasText: text }).first();

try {
  let frame = await load();
  const beam = paragraph(frame, "beamscriber is an interactive installation");
  await beam.scrollIntoViewIfNeeded();
  const box = (await beam.boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height - 6);
  await settle();
  await shot("1-editing");
  const editing = await frame.evaluate(() => {
    const element = document.querySelector("[data-pd-richtext]") as HTMLElement | null;
    return element && { tag: element.tagName, classes: element.className, editable: element.isContentEditable };
  });
  check("mounts on the column itself, keeping its tag and classes", editing?.tag === "DIV" && editing.classes.includes("col text") && editing.editable, editing);
  check("the format bar shows in the shell over the iframe", await page.locator(".pd-format-bar").isVisible());
  const fontBefore = await beam.evaluate((element) => getComputedStyle(element).fontFamily + getComputedStyle(element).fontSize);

  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.type(" Typed");
  check("keeps the page's look while editing", fontBefore === (await beam.evaluate((element) => getComputedStyle(element).fontFamily + getComputedStyle(element).fontSize)));

  const word = await frame.evaluate(() => {
    const walker = document.createTreeWalker(document.querySelector("[data-pd-richtext]")!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.nodeValue!.indexOf("lasers");
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + "lasers".length);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
  });
  const frameBox = (await page.locator("iframe").boundingBox())!;
  await page.mouse.dblclick(frameBox.x + 1 + word!.x, frameBox.y + 1 + word!.y);
  await page.locator('.pd-format-bar [data-command="bold"]').click();
  await settle();
  check("clicking the bar keeps the edit open", (await page.evaluate(() => (window as any).pinedanActive() !== null)) && (await log()).length === 0, await log());
  check("bold shows active in the bar", (await page.locator('.pd-format-bar [data-command="bold"]').getAttribute("aria-pressed")) === "true");
  await shot("2-bold");

  const thanks = beam.locator("xpath=following-sibling::p[1]");
  const thanksBox = (await thanks.boundingBox())!;
  await page.mouse.click(thanksBox.x + 20, thanksBox.y + thanksBox.height - 6);
  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Jane Doe");
  await shot("3-shift-enter");

  await page.mouse.click(20, 20);
  await settle();
  await shot("4-committed");
  const entries = await log();
  check("blur commits and saves", entries.map((entry) => entry.kind).join() === "commit,saved", entries);
  const saved = await site.read("index.html");
  const changed = changedLines(original, saved);
  const lines = original.split("\n");
  const beamLine = lines.find((line) => line.includes("beamscriber is an interactive installation"))!;
  const thanksLine = lines[lines.indexOf(beamLine) + 1]!;
  check(
    "untouched paragraphs stay byte-identical; only the two edited lines change",
    changed.length === 2 &&
      changed[0] === beamLine.replace("box of lasers", "box of <strong>lasers</strong>").replace("treetops.</p>", "treetops. Typed</p>") &&
      changed[1] === thanksLine.replace("Dan Rome</p>", "Dan Rome<br>Jane Doe</p>"),
    { changed, beamLine, thanksLine },
  );
  check("the commit's base equals the source columns minus newlines", entries[0]!.detail.base.includes("<p><strong><u>beamscriber</u> [2023]</strong></p><p>beamscriber is"));
  check("the bar is removed after commit", (await page.locator(".pd-format-bar").count()) === 0);

  frame = await load();
  const before = await frame.evaluate(() => document.querySelector("p strong u")!.closest("div")!.outerHTML);
  const title = paragraph(frame, "Treehouse / Treehome");
  const titleBox = (await title.boundingBox())!;
  await page.mouse.click(titleBox.x + 30, titleBox.y + 8);
  await page.keyboard.type("garbage");
  await page.keyboard.press("Enter");
  await page.keyboard.type("more");
  await settle();
  const typed = await frame.evaluate(() => [...document.querySelectorAll("[data-pd-richtext] > p")].slice(0, 2).map((p) => p.textContent).join("\n"));
  check("typing lands in the edited block", /^Tre?e?garbage\nmore/.test(typed), typed.slice(0, 80));
  await shot("5-before-escape");
  await page.keyboard.press("Escape");
  await settle();
  await shot("6-escaped");
  const after = await frame.evaluate(() => document.querySelector("p strong u")!.closest("div")!.outerHTML);
  check("Esc restores the original DOM exactly", after === before, { before: before.slice(0, 200), after: after.slice(0, 200) });
  check("Esc saves nothing", (await site.read("index.html")) === saved && (await log()).map((entry) => entry.kind).join() === "cancel", await log());

  await page.mouse.click(titleBox.x + 30, titleBox.y + 8);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/html", `<p style="color:red" class="x">pasted <b>bold</b> <span style="font-size:40px">big</span> <img src="x.png"><a href="https://a.b" onclick="alert(1)">link</a></p>`);
    data.setData("text/plain", "pasted bold big link");
    const target = document.querySelector("iframe")!.contentDocument!.querySelector("[data-pd-richtext]")!;
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await settle();
  await shot("7-pasted");
  await page.mouse.click(20, 20);
  await settle();
  const pasted = (await log()).find((entry) => entry.kind === "commit")?.detail.inner as string;
  check("paste is cut down to the allowed subset", !!pasted && pasted.includes("pasted <strong>bold</strong> big <a href=\"https://a.b\">link</a>") && !/<(img|span)|style=|class=|onclick=/.test(pasted), pasted);

  frame = await load();
  const credit = paragraph(frame, "Maryse Boyce");
  await credit.scrollIntoViewIfNeeded();
  const creditBox = (await credit.boundingBox())!;
  await page.mouse.click(creditBox.x + creditBox.width / 2, creditBox.y + creditBox.height - 6);
  await page.mouse.dblclick(creditBox.x + 10, creditBox.y + creditBox.height - 8);
  await page.locator('.pd-format-bar [data-command="link"]').click();
  await page.keyboard.type("https://maryse.example");
  await shot("8-link-field");
  await page.keyboard.press("Enter");
  await settle();
  check("the link field keeps the edit open and applies the link", (await page.evaluate(() => (window as any).pinedanActive()?.state().link)) === "https://maryse.example");
  await shot("9-linked");
  await page.mouse.click(20, 20);
  await settle();
  const linked = (await log()).find((entry) => entry.kind === "commit")?.detail.inner as string;
  check("the committed html carries the link", !!linked && linked.includes(`<p>photo credit:<br><a href="https://maryse.example">Maryse</a> Boyce</p>`), linked);
} finally {
  await browser.close();
  server.stop(true);
}

console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
