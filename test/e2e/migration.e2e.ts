import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";

const repo = Bun.argv[2] ?? join(import.meta.dir, "../../../../danielfreder.com");
const out = Bun.argv[3] ?? join(tmpdir(), "pinedan-migration");
const only = Bun.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
const fresh = Bun.argv.includes("--fresh");
const cli = join(import.meta.dir, "../../src/cli.ts");
const before = join(out, "before");
const after = join(out, "after");
const shots = join(out, "shots");

const viewports = [
  { name: "1920", width: 1920, height: 1080 },
  { name: "1366", width: 1366, height: 768 },
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "412", width: 412, height: 924, mobile: true },
];

async function copyRepo(target: string) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await Bun.$`git -C ${repo} archive HEAD site scripts test package.json | tar -x -C ${target}`.quiet();
  await Bun.$`git init -q && git add -A && git -c user.email=e2e@pinedan -c user.name=e2e commit -qm base`.cwd(target).quiet();
}

function serve(root: string) {
  return Bun.serve({
    port: 0,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname).slice(1);
      const file = Bun.file(join(root, path === "" || path.endsWith("/") ? `${path}index.html` : path));
      return (await file.exists()) ? new Response(file) : new Response("missing", { status: 404 });
    },
  });
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll("img")) img.loading = "eager";
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done; }))));
    await document.fonts.ready;
  });
  await page.waitForTimeout(50);
}

async function shoot(browser: Browser, base: string, viewport: (typeof viewports)[number], pages: string[], suffix: string, skip: boolean) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, isMobile: !!viewport.mobile, hasTouch: !!viewport.mobile, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === "localhost" || host === "127.0.0.1" || host.endsWith("fonts.googleapis.com") || host.endsWith("fonts.gstatic.com")) return route.continue();
    return route.fulfill({ status: 200, contentType: "text/html", body: "" });
  });
  const page = await context.newPage();
  for (const name of pages) {
    const path = join(shots, `${slug(name)}.${viewport.name}.${suffix}.png`);
    if (skip && (await Bun.file(path).exists())) continue;
    await page.goto(`${base}${name}`, { waitUntil: "load" });
    await settle(page);
    await page.screenshot({ path, fullPage: true });
  }
  await context.close();
}

function slug(name: string): string {
  return name.replace(/\//g, "__").replace(/\.html$/, "");
}

async function compare(browser: Browser, a: string, b: string, diffPath: string): Promise<number> {
  const page = await browser.newPage();
  const encode = async (path: string) => `data:image/png;base64,${Buffer.from(await Bun.file(path).arrayBuffer()).toString("base64")}`;
  const result = await page.evaluate(
    async ([left, right]) => {
      const load = (src: string) => new Promise<HTMLImageElement>((done) => Object.assign(new Image(), { src, onload: (event: Event) => done(event.target as HTMLImageElement) }));
      const [x, y] = await Promise.all([load(left!), load(right!)]);
      const width = Math.max(x.width, y.width);
      const height = Math.max(x.height, y.height);
      const pixels = (img: HTMLImageElement) => {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(img, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      };
      const p = pixels(x);
      const q = pixels(y);
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d")!;
      const diff = context.createImageData(width, height);
      let different = 0;
      for (let i = 0; i < p.length; i += 4) {
        const delta = Math.max(Math.abs(p[i]! - q[i]!), Math.abs(p[i + 1]! - q[i + 1]!), Math.abs(p[i + 2]! - q[i + 2]!));
        const grey = 255 - (p[i]! + p[i + 1]! + p[i + 2]!) / 12;
        if (delta > 48) {
          different++;
          diff.data.set([230, 40, 60, 255], i);
        } else diff.data.set([grey, grey, grey, 255], i);
      }
      context.putImageData(diff, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { percent: (100 * different) / (width * height), png: btoa(binary) };
    },
    [await encode(a), await encode(b)],
  );
  await page.close();
  await Bun.write(diffPath, Buffer.from(result.png, "base64"));
  return result.percent;
}

function sheet(rows: { page: string; viewport: string; percent: number; files: string[] }[]): string {
  const byPage = Object.groupBy(rows, (row) => row.page);
  const cell = (row: (typeof rows)[number]) =>
    `<figure><figcaption>${row.viewport}px · <b>${row.percent.toFixed(2)}%</b></figcaption><div class="trio">${row.files.map((file, i) => `<a href="${file}"><img loading="lazy" src="${file}" alt="${["before", "after", "diff"][i]}"></a>`).join("")}</div></figure>`;
  const summary = Object.entries(byPage)
    .map(([page, list]) => `<tr><td><a href="#${slug(page)}">${page}</a></td>${list!.map((row) => `<td class="${row.percent > 5 ? "high" : row.percent > 1 ? "mid" : "low"}">${row.percent.toFixed(2)}</td>`).join("")}</tr>`)
    .join("\n");
  const sections = Object.entries(byPage)
    .map(([page, list]) => `<section id="${slug(page)}"><h2>${page}</h2><div class="views">${list!.map(cell).join("")}</div></section>`)
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Migration contact sheet</title>
<style>
:root { color-scheme: light; --bg: #fff; --ink: #1d1d1d; --muted: #777; --line: #e5e5e5; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--ink); font: 14px/1.4 system-ui, sans-serif; }
table { border-collapse: collapse; margin-bottom: 32px; }
td, th { padding: 4px 10px; border-bottom: 1px solid var(--line); text-align: right; font-variant-numeric: tabular-nums; }
td:first-child, th:first-child { text-align: left; }
.low { color: #1a7f37; } .mid { color: #9a6700; } .high { color: #cf222e; font-weight: 600; }
section { border-top: 1px solid var(--line); padding-top: 12px; margin-top: 24px; }
h2 { font-size: 16px; margin: 0 0 8px; }
.views { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; align-items: start; }
figure { margin: 0; }
figcaption { color: var(--muted); margin-bottom: 4px; }
.trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; max-height: 900px; overflow: auto; border: 1px solid var(--line); }
.trio img { width: 100%; display: block; }
@media (max-width: 900px) { .views { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<h1>Original vs adopted</h1>
<p>Columns per view: original · adopted · diff (red = pixels that differ). Numbers are % of pixels that differ over the taller of the two full-page screenshots.</p>
<table><tr><th>page</th>${viewports.map((viewport) => `<th>${viewport.name}</th>`).join("")}</tr>
${summary}
</table>
${sections}
</body>
</html>
`;
}

await mkdir(shots, { recursive: true });
if (fresh || !(await Bun.file(join(before, "site/index.html")).exists())) await copyRepo(before);
await copyRepo(after);
const adopted = await Bun.$`bun ${cli} adopt ${join(after, "site")} --drop-legacy-css --theme danielfreder`.quiet();
await Bun.write(join(out, "adopt.log"), adopted.stdout);
const pages = (await Array.fromAsync(new Bun.Glob("**/*.html").scan({ cwd: join(before, "site") })))
  .filter((name) => name !== "classic/index.html" && (!only || name.includes(only)))
  .sort();
const servers = [serve(join(before, "site")), serve(join(after, "site"))];
const browser = await chromium.launch({ channel: "chrome" });
const rows: { page: string; viewport: string; percent: number; files: string[] }[] = [];
try {
  for (const viewport of viewports) {
    await shoot(browser, servers[0]!.url.href, viewport, pages, "before", !fresh);
    await shoot(browser, servers[1]!.url.href, viewport, pages, "after", false);
    for (const name of pages) {
      const files = ["before", "after", "diff"].map((kind) => `shots/${slug(name)}.${viewport.name}.${kind}.png`);
      const percent = await compare(browser, join(out, files[0]!), join(out, files[1]!), join(out, files[2]!));
      rows.push({ page: name, viewport: viewport.name, percent, files });
    }
  }
} finally {
  await browser.close();
  for (const server of servers) server.stop(true);
}
const previous = (await Bun.file(join(out, "report.json")).exists()) ? ((await Bun.file(join(out, "report.json")).json()) as typeof rows) : [];
const merged = only ? [...previous.filter((row) => !rows.some((each) => each.page === row.page && each.viewport === row.viewport)), ...rows] : rows;
merged.sort((a, b) => a.page.localeCompare(b.page) || viewports.findIndex((v) => v.name === a.viewport) - viewports.findIndex((v) => v.name === b.viewport));
await Bun.write(join(out, "report.json"), JSON.stringify(merged, null, 2));
await Bun.write(join(out, "index.html"), sheet(merged));
for (const viewport of viewports) {
  const list = merged.filter((row) => row.viewport === viewport.name).map((row) => row.percent);
  console.log(`${viewport.name}: mean ${(list.reduce((a, b) => a + b, 0) / list.length).toFixed(2)}% max ${Math.max(...list).toFixed(2)}%`);
}
for (const row of merged.filter((row) => rows.includes(row))) console.log(`${row.percent.toFixed(2).padStart(6)}%  ${row.viewport.padStart(4)}  ${row.page}`);
console.log(`contact sheet: ${join(out, "index.html")}`);
