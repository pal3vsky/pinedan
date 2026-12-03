import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { siteCssPath, siteJsPath } from "../../src/kit/templates.ts";

const presets = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "390x844", width: 390, height: 844 },
  { name: "412x924", width: 412, height: 924 },
];

const fixtures = join(import.meta.dir, "../kit/fixtures");
const danSite = join(Bun.env.DAN_REPO ?? join(Bun.env.HOME ?? "", "dev/friends/danielfreder.com"), "site");
const out = Bun.env.KIT_SHOTS ?? join(tmpdir(), "pinedan-kit-shots");

const root = await mkdtemp(join(tmpdir(), "pinedan-kit-"));
await cp(join(danSite, "benslop"), join(root, "benslop"), { recursive: true });
await cp(join(danSite, "images/pax"), join(root, "images/pax"), { recursive: true });
await cp(fixtures, join(root, "kit"), { recursive: true });
await cp(siteCssPath, join(root, "site.css"));
await cp(siteCssPath, join(root, "kit/site.css"));
await cp(siteJsPath, join(root, "site.js"));
await cp(siteJsPath, join(root, "kit/site.js"));
const original = await Bun.file(join(root, "benslop/work/pax.html")).text();
await Bun.write(
  join(root, "benslop/work/pax-lightbox.html"),
  original.replace(
    `<link rel="stylesheet" href="../style.css">`,
    `<link rel="stylesheet" href="../../site.css">\n<script src="../../site.js" defer></script>\n$&`,
  ),
);
await cp(join(fixtures, "dan-pax.html"), join(root, "benslop/work/pax-kit.html"));
await mkdir(out, { recursive: true });

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = Bun.file(join(root, path.endsWith("/") ? `${path}index.html` : path));
    return (await file.exists()) ? new Response(file) : new Response("not found", { status: 404 });
  },
});

const pages = [
  { name: "showcase", path: "/kit/showcase.html" },
  { name: "showcase-short", path: "/kit/showcase-short.html" },
  { name: "pax-kit", path: "/benslop/work/pax-kit.html" },
  { name: "pax-original", path: "/benslop/work/pax.html" },
  { name: "pax-lightbox", path: "/benslop/work/pax-lightbox.html" },
];

const problems: string[] = [];

function check(condition: boolean, message: string) {
  if (!condition) problems.push(message);
}

async function lightbox(tab: Page, label: string, opener: string, steps: { count: string; src?: string }[]) {
  const state = () =>
    tab.evaluate(() => {
      const dialog = document.querySelector<HTMLDialogElement>(`dialog[data-kit="lightbox"]`);
      return {
        open: dialog?.open ?? false,
        count: dialog?.querySelector("[data-part=count]")?.textContent ?? "",
        src: dialog?.querySelector<HTMLImageElement>("[data-part=view]")?.src ?? "",
        overflow: getComputedStyle(document.documentElement).overflow,
      };
    });
  const clicked = tab.locator(opener).first();
  await clicked.scrollIntoViewIfNeeded();
  await clicked.click();
  for (const [index, expected] of steps.entries()) {
    if (index > 0) await tab.keyboard.press(index === steps.length - 1 ? "ArrowLeft" : "ArrowRight");
    const now = await state();
    check(now.open && now.overflow === "hidden", `${label}: lightbox not open with scroll locked`);
    check(now.count === expected.count, `${label}: step ${index} count ${now.count} != ${expected.count}`);
    if (expected.src) check(now.src.endsWith(expected.src), `${label}: step ${index} src ${now.src}`);
  }
  await tab.waitForTimeout(250);
  await tab.screenshot({ path: join(out, `lightbox-${label}.png`) });
  await tab.keyboard.press("Escape");
  check(!(await state()).open, `${label}: Escape did not close`);
  const focused = await clicked.evaluate((img) => {
    const active = document.activeElement;
    return active === img || (active?.contains(img) ?? false);
  });
  check(focused, `${label}: focus did not return to the clicked image`);
}
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const preset of presets) {
    const context = await browser.newContext({ viewport: { width: preset.width, height: preset.height } });
    const tab = await context.newPage();
    for (const { name, path } of pages) {
      await tab.goto(new URL(path, server.url).href, { waitUntil: "networkidle" });
      await tab.evaluate(async () => {
        for (const img of document.images) img.loading = "eager";
        for (const frame of document.querySelectorAll("iframe")) frame.loading = "eager";
        await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
      });
      const report = await tab.evaluate(() => {
        const issues: string[] = [];
        const doc = document.documentElement;
        if (doc.scrollWidth > doc.clientWidth) issues.push(`horizontal scroll ${doc.scrollWidth} > ${doc.clientWidth}`);
        for (const embed of document.querySelectorAll<HTMLElement>(`div[data-block="embed"]`)) {
          const [w, h] = (getComputedStyle(embed).getPropertyValue("--ratio") || "16/9").split("/").map(Number);
          const box = embed.getBoundingClientRect();
          if (Math.abs(box.width / box.height - w! / h!) > 0.02) issues.push(`embed ratio ${box.width}x${box.height}`);
        }
        for (const grid of document.querySelectorAll<HTMLElement>(`[data-block="grid"]`)) {
          const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
          const expected = innerWidth <= 640 ? 1 : Number(grid.dataset.cols);
          if (columns !== expected) issues.push(`grid ${grid.dataset.cols} has ${columns} columns`);
        }
        for (const gallery of document.querySelectorAll<HTMLElement>(`[data-block="gallery"]`)) {
          const columns = getComputedStyle(gallery).gridTemplateColumns.split(" ").length;
          const cols = Number(gallery.dataset.cols);
          const expected = innerWidth <= 360 ? 1 : innerWidth <= 640 ? 2 : cols;
          if (columns !== expected) issues.push(`gallery ${cols} has ${columns} columns`);
        }
        return issues;
      });
      for (const issue of report) problems.push(`${name} @ ${preset.name}: ${issue}`);
      await tab.screenshot({ path: join(out, `${name}-${preset.name}.png`), fullPage: true });
      await tab.screenshot({ path: join(out, `${name}-${preset.name}-fold.png`) });
    }
    if (preset.name === "1920x1080" || preset.name === "390x844") {
      await tab.goto(new URL("/kit/showcase.html", server.url).href, { waitUntil: "networkidle" });
      const grid = `[data-block="grid"][data-cols="3"]`;
      await lightbox(tab, `showcase-${preset.name}`, `${grid} >> nth=2 >> img`, [
        { count: "1 / 5", src: "wide.svg" },
        { count: "2 / 5", src: "tall.svg" },
        { count: "3 / 5", src: "small.svg" },
        { count: "2 / 5", src: "tall.svg" },
      ]);
      await lightbox(tab, `gallery-${preset.name}`, `[data-block="gallery"][data-cols="4"] >> nth=0 >> img >> nth=8`, [
        { count: "9 / 9", src: "small.svg" },
        { count: "1 / 9", src: "wide.svg" },
        { count: "9 / 9", src: "small.svg" },
      ]);
      const pax = (n: number) => [`06223`, `06169`, `06203`, `06297`][n]!;
      for (const variant of ["pax-lightbox", "pax-kit"]) {
        await tab.goto(new URL(`/benslop/work/${variant}.html`, server.url).href, { waitUntil: "networkidle" });
        await lightbox(tab, `${variant}-${preset.name}`, `img[src*="${pax(2)}"]`, [
          { count: "3 / 9", src: `${pax(2)}-rthibodeau.jpg` },
          { count: "4 / 9", src: `${pax(3)}-rthibodeau.jpg` },
          { count: "3 / 9", src: `${pax(2)}-rthibodeau.jpg` },
        ]);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.stop(true);
}

console.log(`screenshots in ${out}`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("no layout problems");
