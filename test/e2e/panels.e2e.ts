import { cp, mkdir, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { Site } from "../../src/core/site.ts";
import { band, cell, grid, page as kitPage, siteCssPath, siteJsPath, text } from "../../src/kit/templates.ts";
import { routes as mediaRoutes } from "../../src/routes/media.ts";
import { routes as publishRoutes } from "../../src/routes/publish.ts";
import { routes as structureRoutes } from "../../src/routes/structure.ts";
import { routes as tabsRoutes } from "../../src/routes/tabs.ts";
import { startServer } from "../../src/server.ts";
import shell from "../../src/ui/shell/index.html";
import { png } from "../core/fixtures/media/images.ts";

const source = Bun.argv[2] ?? join(import.meta.dir, "../../../../danielfreder.com/site");
const shots = Bun.argv[3] ?? join(tmpdir(), "pinedan-panels-e2e");
const classic = ["index.html", "photo--video.html", "web.html", "other.html", "bio--contact.html"];
const youtube = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

const root = await mkdtemp(join(tmpdir(), "pinedan-panels-"));
const remote = await mkdtemp(join(tmpdir(), "pinedan-remote-"));
await cp(source, root, { recursive: true });
await cp(siteCssPath, join(root, "site.css"));
await cp(siteJsPath, join(root, "site.js"));
await Bun.write(
  join(root, "kit.html"),
  kitPage({
    title: "kit",
    cssHref: "site.css",
    jsHref: "site.js",
    header: band({ role: "header", inner: [text("<p>kit header</p>")] }),
    main: [band({ inner: [text("<h2>Kit page</h2>"), grid({ cols: 2, cells: [cell([text("<p>left cell</p>")]), cell([text("<p>right cell</p>")])] })] })],
    footer: band({ role: "footer", inner: [text("<p>kit footer</p>")] }),
  }),
);
await Bun.write(join(root, "images/spare/leftover.png"), png(40, 40));
const git = (cwd: string) => Bun.$.cwd(cwd).env({ ...process.env, GIT_AUTHOR_NAME: "e2e", GIT_AUTHOR_EMAIL: "e2e@pinedan", GIT_COMMITTER_NAME: "e2e", GIT_COMMITTER_EMAIL: "e2e@pinedan" });
await git(remote)`git init -q --bare -b main`.quiet();
await git(root)`git init -q -b main && git add -A && git commit -qm base && git remote add origin ${remote} && git push -q -u origin main`.quiet();
await mkdir(shots, { recursive: true });

const originals = Object.fromEntries(await Promise.all(classic.map(async (name) => [name, await Bun.file(join(root, name)).text()] as const)));
const site = new Site(root);
const quiet = async () => new Response("", { status: 404 });
const server = startServer({
  site,
  port: 0,
  shell,
  routes: { ...publishRoutes(site), ...tabsRoutes(site), ...mediaRoutes(site, { fetch: quiet }), ...structureRoutes(site) },
});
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

async function read(name: string) {
  return Bun.file(join(root, name)).text();
}

async function until(condition: () => Promise<boolean>, message: string, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await condition()) return check(true, message);
    await Bun.sleep(100);
  }
  check(false, message);
}

async function toast(text: string) {
  await page.locator(".toast", { hasText: text }).waitFor();
}

async function frameReady(file: string) {
  await page.waitForFunction((name) => {
    const frame = document.querySelector("iframe");
    return frame?.contentDocument?.location.pathname.endsWith(name) && frame.contentDocument.body?.hasAttribute("data-pd");
  }, file);
}

const frame = page.frameLocator("iframe");

try {
  await page.goto(`${server.url}__pinedan/`);
  await frameReady("index.html");
  await page.waitForFunction(() => document.querySelectorAll("select option").length > 0);

  await page.locator('button[aria-label="Tabs"]').click();
  await page.locator(".tab-row").first().waitFor();
  check((await page.locator(".tab-label").allTextContents()).join(",") === "installation,photo & video,web,other,bio / contact", "tabs popover lists the five tabs in order");
  await page.locator(".tab-row", { hasText: "web.html" }).hover();
  await shot("01-tabs");
  await page.locator('button[aria-label="Rename web"]').click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("websites");
  await page.keyboard.press("Enter");
  await toast("Renamed the tab");
  await until(async () => (await Promise.all(classic.map(read))).every((html) => html.includes(">websites</a>")), "renaming a tab rewrites the menu on all five classic pages");
  check((await page.locator(".tab-label").allTextContents()).includes("websites"), "popover shows the new name");
  await shot("02-tab-renamed");
  await page.keyboard.press("Escape");
  await page.locator(".popover").waitFor({ state: "detached" });

  await page.locator('button[aria-label^="Undo"]').click();
  await until(async () => (await Promise.all(classic.map(read))).every((html, index) => html === originals[classic[index]!]), "undo restores all five pages exactly");

  await page.locator('button[aria-label="Tabs"]').click();
  await page.locator(".add-row", { hasText: "Add tab" }).click();
  await page.keyboard.type("Sound Art");
  await shot("03-add-tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.search.includes("sound-art.html"));
  await frameReady("sound-art.html");
  const added = await read("sound-art.html");
  check(added.includes("<title>dan freder - Sound Art</title>"), "new page keeps the site title pattern");
  check(added.includes('<li class="active"><a href="sound-art.html">Sound Art</a></li>'), "new page marks its own tab current");
  check(added.includes('<link rel="stylesheet" href="classic.css">'), "new page copies the site's head");
  check((await Promise.all(classic.map(read))).every((html) => html.includes('href="sound-art.html">Sound Art</a>')), "every classic page gains the new tab");
  check(await frame.locator("h1", { hasText: "Sound Art" }).count(), "the new page opens in the editor");
  await page.keyboard.press("Escape");
  await shot("04-tab-added");

  await page.keyboard.press("Control+k");
  await page.keyboard.type("new page");
  await page.keyboard.press("Enter");
  await page.locator('input[aria-label="Page title"]').fill("Notes");
  check((await page.locator('input[aria-label="Page file"]').inputValue()) === "notes.html", "new page suggests a file name from the title");
  await page.locator('input[aria-label="Page file"]').fill("benslop/work/notes.html");
  await shot("04b-new-page");
  await page.locator(".button", { hasText: "Create page" }).click();
  await page.waitForFunction(() => location.search.includes("notes.html"));
  await frameReady("benslop/work/notes.html");
  const notes = await read("benslop/work/notes.html");
  check(notes.includes('<li><a href="../../web.html">web</a></li>') && notes.includes('href="../../classic.css"'), "new page in a subfolder gets rebased links and the tab menu");
  check(!notes.includes('class="active"') && !(await read("index.html")).includes("notes.html"), "a new page is not added to the tabs");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("delete page");
  await page.keyboard.press("Enter");
  await page.locator(".button.danger:not([disabled])", { hasText: "Delete page" }).waitFor();
  await shot("04c-delete-page");
  await page.locator(".button.danger", { hasText: "Delete page" }).click();
  await until(async () => !(await Bun.file(join(root, "benslop/work/notes.html")).exists()), "Delete page removes the file");
  await frameReady("index.html");
  await page.keyboard.press("Escape");
  await page.locator("select").selectOption("sound-art.html");
  await frameReady("sound-art.html");

  const heading = frame.locator("h1", { hasText: "Sound Art" });
  const drop = await page.frames()[1]!.evaluateHandle((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "Red Square.png", { type: "image/png" }));
    return data;
  }, [...png(64, 48, { alpha: true })]);
  const bottom = await heading.evaluate((element) => element.closest("[data-block]")!.getBoundingClientRect().bottom - 2);
  await heading.dispatchEvent("dragover", { dataTransfer: drop, clientY: bottom });
  await shot("05-drop-indicator");
  await heading.dispatchEvent("drop", { dataTransfer: drop, clientY: bottom });
  await toast("Image added");
  const images = await readdir(join(root, "images/sound-art"));
  check(images.length === 1 && images[0] === "red-square.png", `dropped PNG is uploaded to images/sound-art/${images[0]}`);
  await until(async () => (await read("sound-art.html")).includes('<figure data-block="image"><img src="images/sound-art/red-square.png" alt="Red Square" loading="lazy"></figure>'), "an image block is inserted into the page");
  await frame.locator('img[src="images/sound-art/red-square.png"]').waitFor();
  await frame.locator('img[src="images/sound-art/red-square.png"]').click();
  await page.locator(".inspector").waitFor();
  await page.locator('.inspector input[aria-label="Image description"]').fill("A red square");
  await page.keyboard.press("Enter");
  await toast("Description saved");
  check((await read("sound-art.html")).includes('alt="A red square"'), "alt text saves from the image toolbar");
  await shot("06-image-inspector");

  await page.locator('button[aria-label="Add image, video or link"]').click();
  await page.locator(".thumb").first().waitFor();
  check(await page.locator(".thumb .unused").count(), "image picker marks unused images");
  await page.locator('input[aria-label="Filter images"]').fill("soundhouse");
  await shot("07-media-picker");
  await page.keyboard.press("Escape");

  await page.locator("select").selectOption("kit.html");
  await frameReady("kit.html");
  await frame.locator("p", { hasText: "right cell" }).click();
  await frame.locator("body").press("Escape");
  await frame.locator("body").press("Escape");
  await frame.locator("body").press("Escape");
  check((await page.locator(".crumbs button.current").textContent()) === "cell", "Esc walks up to the grid cell");
  await page.frames()[1]!.evaluate((url) => {
    const data = new DataTransfer();
    data.setData("text/plain", url);
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, youtube);
  await toast("Video added");
  const kit = await read("kit.html");
  check(
    /<div data-block="cell">\s*<div data-block="text"><p>right cell<\/p><\/div>\s*<div data-block="embed" data-src="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ" style="--ratio: 16\/9">\s*<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/.test(kit),
    "pasting a YouTube link into a cell inserts an embed block there",
  );
  await frame.locator('[data-block="embed"]').waitFor();
  await frame.locator('[data-block="embed"]').click();
  await page.locator('.inspector input[aria-label="Embed link"]').waitFor();
  check((await page.locator('.inspector input[aria-label="Embed link"]').inputValue()) === youtube, "selected embed shows its link");
  await shot("08-embed");

  await page.locator('button[aria-label^="Publish"] .badge').waitFor();
  check(Number(await page.locator('button[aria-label^="Publish"] .badge').textContent()) > 0, "publish badge counts unpublished changes");
  await page.locator('button[aria-label^="Publish"]').click();
  await page.locator(".changes li").first().waitFor();
  const summary = await page.locator(".changes li").allTextContents();
  check(summary.some((line) => line.includes("Sound Art")), `change list is in plain words: ${summary.join(" / ")}`);
  await page.locator('input[aria-label="Note about these changes"]').fill("Add sound art page");
  await shot("09-publish-sheet");
  await page.locator(".sheet-body .button.primary").click();
  await page.locator(".notice.success").waitFor({ timeout: 30_000 });
  await shot("10-published");
  const pushed = (await git(remote)`git log -1 --format=%s main`.text()).trim();
  check(pushed === "Add sound art page", "the commit reached the remote with Dan's note");
  const tree = await git(remote)`git ls-tree -r --name-only main`.text();
  check(tree.includes("sound-art.html") && tree.includes("images/sound-art/red-square.png"), "the remote has the new page and image");
  await page.keyboard.press("Escape");
  await until(async () => !(await page.locator('button[aria-label^="Publish"] .badge').count()), "badge clears after publishing");

  const other = await mkdtemp(join(tmpdir(), "pinedan-other-"));
  await git(other)`git clone -q ${remote} . && echo "<!-- elsewhere -->" >> other.html && git commit -qam "Edit from elsewhere" && git push -q`.quiet();
  await Bun.write(join(root, "bio--contact.html"), (await read("bio--contact.html")).replace("</main>", "<p>local</p>\n</main>"));
  await page.locator('button[aria-label^="Publish"]').click();
  await page.locator(".button", { hasText: "Get latest" }).waitFor();
  await shot("11-behind");
  await page.locator(".button", { hasText: "Get latest" }).click();
  await page.locator(".notice", { hasText: "Got 1 newer change" }).waitFor();
  check((await read("other.html")).includes("<!-- elsewhere -->") && (await read("bio--contact.html")).includes("<p>local</p>"), "Get latest pulls GitHub's change and keeps local edits");
  await shot("12-synced");

  check(!errors.length, `no page errors ${errors.join("; ")}`);
  console.log(`screenshots in ${shots}`);
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  await browser.close();
  server.stop(true);
}
