import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { Site } from "../../src/core/site.ts";
import { routes as adoptRoutes } from "../../src/routes/adopt.ts";
import { routes as layoutRoutes } from "../../src/routes/layout.ts";
import { routes as mediaRoutes } from "../../src/routes/media.ts";
import { routes as richtextRoutes } from "../../src/routes/richtext.ts";
import { routes as structureRoutes } from "../../src/routes/structure.ts";
import { routes as tabsRoutes } from "../../src/routes/tabs.ts";
import { routes as themeRoutes } from "../../src/routes/theme.ts";
import { startServer } from "../../src/server.ts";
import shell from "../../src/ui/shell/index.html";

const repo = Bun.argv[2] ?? join(import.meta.dir, "../../../../danielfreder.com");
const shots = Bun.argv[3] ?? join(tmpdir(), "pinedan-migrated");
const cli = join(import.meta.dir, "../../src/cli.ts");
const work = await mkdtemp(join(tmpdir(), "pinedan-migrated-"));
const root = join(work, "site");
await mkdir(shots, { recursive: true });
await Bun.$`git -C ${repo} archive HEAD site scripts test package.json | tar -x -C ${work}`.quiet();
const git = (strings: TemplateStringsArray, ...values: string[]) => Bun.$`git -c user.email=e2e@pinedan -c user.name=e2e ${{ raw: String.raw(strings, ...values) }}`.cwd(work).quiet();
await git`init -q`;
await git`add -A`;
await git`commit -qm base`;

const failures: string[] = [];
function check(condition: unknown, message: string) {
  console.log(`${condition ? "ok  " : "FAIL"} ${message}`);
  if (!condition) failures.push(message);
}

const adopted = await Bun.$`bun ${cli} adopt site --drop-legacy-css --theme danielfreder`.cwd(work).quiet();
check(adopted.exitCode === 0, "pinedan adopt runs");
await git`add -A`;
await git`commit -qm adopt`;

const checked = await Bun.$`bun scripts/check.ts site`.cwd(work).quiet().nothrow();
check(checked.exitCode === 0 && checked.stdout.toString().includes("looks good"), `scripts/check.ts passes (${checked.stdout.toString().trim()}${checked.stderr.toString().trim()})`);
const tested = await Bun.$`bun test`.cwd(work).quiet().nothrow();
check(tested.exitCode === 0, `Dan's bun test passes (${/(\d+) pass/.exec(tested.stderr.toString())?.[0] ?? tested.stderr.toString().slice(-200)})`);

const again = await Bun.$`bun ${cli} adopt site --drop-legacy-css --theme danielfreder`.cwd(work).quiet();
const status = (await git`status --porcelain`).stdout.toString().trim();
check(again.stdout.toString().includes("nothing changed") && status === "", "re-running adopt is a no-op");

const site = new Site(root);
const server = startServer({
  site,
  port: 0,
  shell,
  routes: { ...tabsRoutes(site), ...mediaRoutes(site), ...structureRoutes(site), ...richtextRoutes(site), ...adoptRoutes(site), ...layoutRoutes(site), ...themeRoutes(site) },
});
const plain = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname).slice(1);
    const file = Bun.file(join(root, path === "" || path.endsWith("/") ? `${path}index.html` : path));
    return (await file.exists()) ? new Response(file) : new Response("missing", { status: 404 });
  },
});
const browser = await chromium.launch({ channel: "chrome" });

async function lightbox(page: Page, file: string, selector: string, size: number) {
  await page.goto(`${plain.url}${file}`);
  const first = page.locator(selector).first();
  await first.scrollIntoViewIfNeeded();
  await first.click();
  const dialog = page.locator(`dialog[data-kit="lightbox"]`);
  await dialog.waitFor();
  const count = () => dialog.locator(`[data-part="count"]`).textContent();
  check((await count()) === `1 / ${size}`, `${file}: clicking a gallery image opens the lightbox at 1 / ${size}`);
  await page.keyboard.press("ArrowRight");
  check((await count()) === `2 / ${size}`, `${file}: → shows the next image`);
  await page.screenshot({ path: join(shots, `lightbox-${file.replace(/\//g, "__")}.png`) });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  check((await count()) === `${size} / ${size}`, `${file}: ← wraps to the last image`);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  check(!(await dialog.evaluate((element: HTMLDialogElement) => element.open)), `${file}: Esc closes the lightbox`);
}

async function numstat(file: string): Promise<string> {
  return (await git`diff --numstat -- site/${file}`).stdout.toString().trim().split("\t").slice(0, 2).join("/");
}

type Targets = { hash: string; text: { id: number; inner: string } | null; image: { id: number; link: number | null; src: string } | null };

try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
  await lightbox(page, "index.html", `[data-block="gallery"] img`, 9);
  await lightbox(page, "benslop/work/pax.html", `[data-block="gallery"] img`, 9);
  await lightbox(page, "other.html", `img[src*="biomorph-3"]`, 3);

  const pages = (await site.pages()).filter((file) => file !== "classic/index.html");
  const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  editor.on("pageerror", (error) => errors.push(error.message));
  let texts = 0;
  let images = 0;
  for (const file of pages) {
    await editor.goto(`${server.url}__pinedan/?page=${encodeURIComponent(file)}`);
    const frame = editor.frameLocator("iframe");
    await frame.locator("body[data-pd]").waitFor();
    const targets: Targets = await frame.locator("html").evaluate((html) => {
      const text = html.querySelector<HTMLElement>(`main [data-block="text"][data-pd]:has(p)`);
      const img = html.querySelector<HTMLImageElement>(`main [data-block="image"] img[data-pd]`);
      const link = img?.closest("a[data-pd]");
      return {
        hash: html.getAttribute("data-pd-hash")!,
        text: text ? { id: Number(text.dataset.pd), inner: text.innerHTML.replace(/ data-pd="\d+"/g, "") } : null,
        image: img ? { id: Number(img.dataset.pd), link: link ? Number((link as HTMLElement).dataset.pd) : null, src: img.getAttribute("src")! } : null,
      };
    });
    if (file === "index.html" || file === "benslop/work/pax.html") await editor.screenshot({ path: join(shots, `editor-${file.replace(/\//g, "__")}.png`) });
    let hash = targets.hash;
    if (targets.text) {
      const inner = targets.text.inner.replace(/(<p[^>]*>)/, "$1Edited: ");
      const response = await fetch(`${server.url}__pinedan/api/inner`, { method: "POST", body: JSON.stringify({ file, hash, id: targets.text.id, inner }) });
      const result = (await response.json()) as { hash: string };
      hash = result.hash;
      const stat = await numstat(file);
      check(response.ok && stat === "1/1", `${file}: a text edit changes one line (${stat})`);
      texts++;
    }
    if (targets.image) {
      const src = targets.image.src.replace(/[^/]+$/, "replaced.jpg");
      const changes = [{ kind: "attribute", id: targets.image.id, name: "src", value: src }, ...(targets.image.link === null ? [] : [{ kind: "attribute", id: targets.image.link, name: "href", value: src }])];
      const response = await fetch(`${server.url}__pinedan/api/edits`, { method: "POST", body: JSON.stringify({ file, hash, changes }) });
      const diff = (await git`diff -U0 -- site/${file}`).stdout.toString();
      const lines = diff.split("\n").filter((line) => /^[-+][^-+]/.test(line));
      check(response.ok && lines.length === (targets.text ? 4 : 2) && diff.includes("replaced.jpg"), `${file}: an image replace adds no lines beyond the edited ones (${lines.length / 2} line(s) changed in total)`);
      images++;
    }
    await git`checkout -- site/${file}`;
  }
  check(errors.length === 0, `the editor opened ${pages.length} pages without page errors (${errors.slice(0, 3).join("; ")})`);
  console.log(`${texts} text edits, ${images} image replaces`);
} finally {
  await browser.close();
  server.stop(true);
  plain.stop(true);
}
console.log(failures.length ? `\n${failures.length} failure(s)` : `\nall good; migrated copy at ${work}`);
process.exit(failures.length ? 1 : 0);
