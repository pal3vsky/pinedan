import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { adoptPage, dropLegacyCss } from "../../src/core/adopt.ts";
import { siteCssPath, siteJsPath } from "../../src/kit/templates.ts";

const repo = Bun.argv[2] ?? join(import.meta.dir, "../../../../danielfreder.com");
const shots = Bun.argv[3] ?? join(tmpdir(), "pinedan-rehearsal");
const work = await mkdtemp(join(tmpdir(), "pinedan-rehearsal-"));
const root = join(work, "site");
await cp(join(repo, "site"), root, { recursive: true });
await cp(join(repo, "scripts/check.ts"), join(work, "check.ts"));
await Bun.$`git init -q && git add -A && git -c user.email=e2e@pinedan -c user.name=e2e commit -qm base`.cwd(root).quiet();
await mkdir(shots, { recursive: true });

const pages = (await Array.fromAsync(new Bun.Glob("**/*.html").scan({ cwd: root }))).sort();
const viewports = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "phone", width: 390, height: 844 },
];

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname).slice(1);
    const file = Bun.file(join(root, path === "" || path.endsWith("/") ? `${path}index.html` : path));
    return (await file.exists()) ? new Response(file) : new Response("missing", { status: 404 });
  },
});

const browser = await chromium.launch({ channel: "chrome" });

async function capture(stage: string) {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
    for (const name of pages) {
      await page.goto(`${server.url}${name}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready).catch(() => page.waitForLoadState("load"));
      await page.screenshot({ path: join(shots, `${name.replace(/\//g, "__").replace(/\.html$/, "")}.${viewport.name}.${stage}.png`) });
    }
    await page.close();
  }
}

async function check(): Promise<string> {
  const result = await Bun.$`bun ${join(work, "check.ts")} ${root}`.cwd(work).quiet().nothrow();
  return `${result.stdout}${result.stderr}`.trim();
}

try {
  await capture("before");
  const report: string[] = [];
  for (const name of pages) {
    const path = join(root, name);
    const { html, steps } = adoptPage(await Bun.file(path).text(), { file: name });
    await Bun.write(path, html);
    const kinds = Object.entries(Object.groupBy(steps, (step) => step.kind)).map(([kind, list]) => `${kind}×${list!.length}`);
    report.push(`${name}\t${steps.length} steps\t${kinds.join(" ")}`);
  }
  await cp(siteCssPath, join(root, "site.css"));
  await cp(siteJsPath, join(root, "site.js"));
  const checked = await check();
  console.log(checked);
  if (!checked.includes("looks good")) throw new Error("checker failed after adoption");
  const numstat = (await Bun.$`git add -A && git diff --cached --numstat`.cwd(root).quiet().text()).trim();
  await capture("after");
  await Bun.$`git -c user.email=e2e@pinedan -c user.name=e2e commit -qm adopt`.cwd(root).quiet();
  for (const name of pages) {
    const path = join(root, name);
    await Bun.write(path, dropLegacyCss(await Bun.file(path).text()));
  }
  const dropped = await check();
  if (!dropped.includes("looks good")) throw new Error("checker failed after dropping legacy css");
  await capture("kit");
  await Bun.write(join(shots, "report.txt"), [...report, "", "added\tremoved\tfile", numstat, ""].join("\n"));
  console.log(report.join("\n"));
  console.log(numstat);
  console.log(`site copy at ${root}, screenshots in ${shots}`);
} finally {
  await browser.close();
  server.stop(true);
}
