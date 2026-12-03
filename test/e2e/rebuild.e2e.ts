import { cp, mkdir, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, posix } from "node:path";
import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import { chromium } from "playwright-core";
import { band, cell, escapeHtml, grid, image, page, pager, text, type Align } from "../../src/kit/templates.ts";

type Element = DefaultTreeAdapterMap["element"];
type Node = DefaultTreeAdapterMap["node"];
type Doc = DefaultTreeAdapterMap["document"];
type Op = Record<string, unknown>;
type Block = { html: string; cells?: string[][] };

const repo = join(import.meta.dir, "../..");
const cli = join(repo, "src/cli.ts");
const danRepo = join(Bun.env.HOME ?? "", "dev/friends/danielfreder.com");
const original = join(danRepo, "site");
const out = Bun.env.REBUILD_SHOTS ?? join(tmpdir(), "pinedan-rebuild-shots");
const work = await mkdtemp(join(tmpdir(), "pinedan-rebuild-"));
const root = join(work, "site");
const problems: string[] = [];
const stats = { structure: 0, edit: 0, edits: 0, tabs: 0, upload: 0, embed: 0 };

const classicPages = [
  { href: "index.html", label: "installation" },
  { href: "photo--video.html", label: "photo & video" },
  { href: "web.html", label: "web" },
  { href: "other.html", label: "other" },
  { href: "bio--contact.html", label: "bio / contact" },
];

const classicTheme = `@import url("https://fonts.googleapis.com/css2?family=Oxygen:wght@400;700&family=Raleway:ital,wght@0,400;0,700;1,400&display=swap");
:root {
  --font-body: "Raleway", sans-serif;
  --font-heading: "Oxygen", sans-serif;
  --color-text: #626262;
  --color-muted: #8e8e8e;
  --color-accent: #5199a8;
  --max-width: 992px;
  --gutter: 16px;
  --gap: 10px;
  --text-base: 15px;
  --measure: 100%;
}
body { line-height: 1.2; padding-bottom: 100px; }
main > [data-block="band"] { padding-block: 32px; }
[data-block="text"] a { text-decoration: none; }
[data-block="text"] p { margin-bottom: 1.2em; }
[data-block="text"] h2 { margin: 16px 0 0; color: #484848; font: 700 15px "Raleway", sans-serif; }
[data-role="header"] { padding-block: 52px 40px; }
[data-role="header"] [data-block="text"] a { color: #484848; font: 700 22px "Oxygen", sans-serif; letter-spacing: 4px; }
[data-block="tabs"] { gap: 0; }
[data-block="tabs"] a { padding: 10px 14px; border: 0; color: #8e8e8e; font: 16px "Oxygen", sans-serif; text-transform: uppercase; letter-spacing: 4px; }
[data-block="tabs"] a[aria-current="page"] { border: 0; background: #f6f6f6; color: #484848; }
[data-block="grid"]:not([style*="--cell-ratio"]) { gap: 30px; }
[data-block="image"] figcaption { color: inherit; font-size: 90%; }
@media (max-width: 767px) {
  [data-block="tabs"] a { padding: 6px 8px; font-size: 13px; letter-spacing: 2px; }
}`;

const benslopTheme = `:root {
  --font-body: "Helvetica Neue", Helvetica, Arial, sans-serif;
  --color-text: #111;
  --color-muted: #8a8a8a;
  --color-line: #e6e6e6;
  --color-accent: #111;
  --measure: 34rem;
  --max-width: 1196px;
  --gap: 12px;
  --text-base: 15px;
}
body { line-height: 1.5; }
main > [data-block="band"] { padding-block: 56px 0; }
[data-role="header"], [data-role="footer"] { padding-block: 28px; }
[data-role="footer"] { margin-top: 96px; font-size: 13px; }
[data-role="header"] p a + a { margin-left: 1.25rem; }
[data-block="text"] h1 { font-size: clamp(24px, 3.2vw, 36px); }
[data-block="text"] h2 { color: var(--color-muted); font-size: 13px; font-weight: 400; }
[data-block="text"] a { text-decoration-color: var(--color-muted); }`;

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function attr(element: Element, name: string): string | undefined {
  return element.attrs.find((a) => a.name === name)?.value;
}

function hasClass(element: Element, name: string): boolean {
  return (attr(element, "class") ?? "").split(/\s+/).includes(name);
}

function kids(node: Element | Doc): Element[] {
  return node.childNodes.filter(isElement);
}

function all(node: Element | Doc, test: (element: Element) => boolean): Element[] {
  const found: Element[] = [];
  const visit = (current: Element | Doc) => {
    for (const child of kids(current)) {
      if (test(child)) found.push(child);
      visit(child);
    }
  };
  visit(node);
  return found;
}

function one(node: Element | Doc, test: (element: Element) => boolean): Element {
  const found = all(node, test)[0];
  if (!found) throw new Error("element not found");
  return found;
}

const tag = (name: string) => (element: Element) => element.tagName === name;

function textOf(node: Node): string {
  if (node.nodeName === "#text") return (node as DefaultTreeAdapterMap["textNode"]).value;
  return "childNodes" in node ? node.childNodes.map(textOf).join("") : "";
}

function relativeTo(page: string, target: string): string {
  return posix.relative(posix.dirname(page), target) || posix.basename(target);
}

let base = "";
let icon = "favicon.svg";

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${base}__pinedan/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} ${JSON.stringify(body).slice(0, 300)}: ${await response.text()}`);
  stats[path as keyof typeof stats]++;
  return response.json() as Promise<T>;
}

async function load(file: string): Promise<{ hash: string; doc: Doc }> {
  const html = await (await fetch(`${base}${file}`)).text();
  const hash = /data-pd-hash="([^"]+)"/.exec(html)?.[1];
  if (!hash) throw new Error(`no hash for ${file}`);
  return { hash, doc: parse(html) };
}

const pd = (element: Element) => Number(attr(element, "data-pd"));

async function structure(file: string, op: (doc: Doc) => Op) {
  const { hash, doc } = await load(file);
  await post("structure", { file, hash, op: op(doc) });
}

const insert = (file: string, target: (doc: Doc) => Element, position: string, html: string) =>
  structure(file, (doc) => ({ kind: "insert", target: pd(target(doc)), position, html }));

const remove = (file: string, target: (doc: Doc) => Element) => structure(file, (doc) => ({ kind: "remove", id: pd(target(doc)) }));

async function edits(file: string, changes: (doc: Doc) => Op[]) {
  const { hash, doc } = await load(file);
  const list = changes(doc);
  if (list.length) await post("edits", { file, hash, changes: list });
}

const mainOf = (doc: Doc) => one(doc, tag("main"));
const headOf = (doc: Doc) => one(doc, tag("head"));
const innerOf = (element: Element) => one(element, (child) => attr(child, "data-inner") !== undefined);
const lastBand = (doc: Doc) => kids(mainOf(doc)).at(-1)!;
const lastChild = (element: Element) => kids(element).at(-1)!;

async function addBand(file: string, options: { align?: Align }, blocks: Block[]) {
  await insert(file, mainOf, "append", band({ ...options, inner: [] }));
  for (const block of blocks) {
    await insert(file, (doc) => innerOf(lastBand(doc)), "append", block.html);
    for (const content of block.cells ?? []) {
      await insert(file, (doc) => lastChild(innerOf(lastBand(doc))), "append", cell([]));
      for (const html of content) await insert(file, (doc) => lastChild(lastChild(innerOf(lastBand(doc)))), "append", html);
    }
  }
}

const uploads = new Map<string, string>();

async function upload(source: string, file: string): Promise<string> {
  const known = uploads.get(source);
  if (known) return known;
  const form = new FormData();
  form.append("file", new File([await Bun.file(join(original, source)).bytes()], basename(source)));
  form.append("page", file);
  const response = await fetch(`${base}__pinedan/api/upload`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`upload ${source}: ${await response.text()}`);
  stats.upload++;
  const { path } = (await response.json()) as { path: string };
  uploads.set(source, path);
  return path;
}

const embeds = new Map<string, string>();

async function embedFor(src: string): Promise<string> {
  const id = /embed\/([\w-]{11})/.exec(src)?.[1];
  if (!id) throw new Error(`not a youtube embed: ${src}`);
  const url = `https://www.youtube.com/watch?v=${id}`;
  if (!embeds.has(url)) embeds.set(url, (await post<{ html: string }>("embed", { url })).html);
  return embeds.get(url)!;
}

async function readOriginal(file: string): Promise<Doc> {
  return parse(await Bun.file(join(original, file)).text());
}

function sourceOf(file: string, element: Element, name: string): string {
  return posix.normalize(posix.join(posix.dirname(file), attr(element, name)!));
}

async function imageBlock(file: string, img: Element, link?: Element, caption?: string): Promise<string> {
  const src = relativeTo(file, await upload(sourceOf(file, img, "src"), file));
  const external = link && /^https?:/.test(attr(link, "href")!);
  const href = link ? (external ? attr(link, "href") : relativeTo(file, await upload(sourceOf(file, link, "href"), file))) : undefined;
  return image({ src, alt: attr(img, "alt") ?? "", href, caption });
}

async function galleryBlocks(file: string, gallery: Element, perGrid: number, columns?: string): Promise<Block[]> {
  const items = await Promise.all(
    kids(gallery).map(async (link) => [await imageBlock(file, one(link, tag("img")), link.tagName === "a" ? link : undefined)]),
  );
  const blocks: Block[] = [];
  for (let i = 0; i < items.length; i += perGrid) {
    blocks.push({ html: grid({ cols: 3, ratio: "4/3", columns, cells: [] }), cells: items.slice(i, i + perGrid) });
  }
  return blocks;
}

async function flowBlocks(file: string, container: Element): Promise<{ flow: string[]; hoisted: Block[] }> {
  const flow: string[] = [];
  const hoisted: Block[] = [];
  let paragraphs: string[] = [];
  const flush = () => {
    if (paragraphs.length) flow.push(text(paragraphs.join("")));
    paragraphs = [];
  };
  for (const child of kids(container)) {
    if (child.tagName !== "p") flush();
    if (child.tagName === "p") paragraphs.push(`<p>${serialize(child)}</p>`);
    else if (hasClass(child, "video")) flow.push(await embedFor(attr(one(child, tag("iframe")), "src")!));
    else if (hasClass(child, "gallery")) {
      const four = hasClass(child, "cols-4");
      hoisted.push(...(await galleryBlocks(file, child, four ? 4 : 9, four ? "repeat(4, minmax(0, 1fr))" : undefined)));
    } else if (child.tagName === "a") flow.push(await imageBlock(file, one(child, tag("img")), child));
    else if (child.tagName === "img") flow.push(await imageBlock(file, child));
    else if (child.tagName === "figure" && hasClass(child, "link")) {
      flow.push(await imageBlock(file, one(child, tag("img")), one(child, tag("a")), textOf(one(child, tag("figcaption")))));
    } else if (child.tagName === "figure") {
      flow.push(await embedFor(attr(one(child, tag("iframe")), "src")!));
      flow.push(text(`<p>${serialize(one(child, tag("figcaption")))}</p>`));
    } else throw new Error(`unhandled <${child.tagName} class="${attr(child, "class")}"> in ${file}`);
  }
  flush();
  return { flow, hoisted };
}

const rowColumns: Record<string, string | undefined> = { wide: "3fr 2fr", half: undefined, third: "34fr 66fr" };

async function classicSection(file: string, section: Element, heading: string | null): Promise<Block[]> {
  const lead = heading ? [{ html: text(`<h2>${heading}</h2>`) }] : [];
  if (hasClass(section, "row")) {
    const kind = Object.keys(rowColumns).find((name) => hasClass(section, name))!;
    const cols = await Promise.all(kids(section).map((col) => flowBlocks(file, col)));
    return [
      ...lead,
      { html: grid({ cols: 2, columns: rowColumns[kind], cells: [] }), cells: cols.map((col) => col.flow) },
      ...cols.flatMap((col) => col.hoisted),
    ];
  }
  if (hasClass(section, "pair")) {
    const cells = await Promise.all(kids(section).map(async (figure) => (await flowBlocks(file, { ...figure, childNodes: [figure] } as Element)).flow));
    return [...lead, { html: grid({ cols: 2, cells: [] }), cells }];
  }
  const { flow, hoisted } = await flowBlocks(file, section);
  return [...lead, ...flow.map((html) => ({ html })), ...hoisted];
}

function classicHeader(): string {
  return band({ role: "header", align: "center", inner: [text(`<p><a href="./">dan freder</a></p>`)] });
}

async function addStyle(file: string, css: string) {
  await insert(file, headOf, "append", `<style>\n${css}\n</style>`);
}

async function fixTitles(file: string, originalDoc: Doc) {
  const titles = new Map(
    all(originalDoc, tag("iframe")).map((frame) => [/embed\/([\w-]{11})/.exec(attr(frame, "src")!)![1]!, attr(frame, "title")!]),
  );
  await edits(file, (doc) =>
    all(doc, tag("iframe")).flatMap((frame) => {
      const title = titles.get(/embed\/([\w-]{11})/.exec(attr(frame, "src")!)?.[1] ?? "");
      return title && title !== attr(frame, "title") ? [{ kind: "attribute", id: pd(frame), name: "title", value: title }] : [];
    }),
  );
}

async function buildClassic(file: string) {
  const source = await readOriginal(file);
  let heading: string | null = null;
  for (const section of kids(mainOf(source))) {
    if (section.tagName === "hr") continue;
    if (section.tagName === "h2") {
      heading = serialize(section);
      continue;
    }
    await addBand(file, {}, await classicSection(file, section, heading));
    heading = null;
  }
  await fixTitles(file, source);
}

function benslopChrome(file: string) {
  const home = relativeTo(file, "benslop/index.html").replace(/index\.html$/, "") || "./";
  const header = band({
    role: "header",
    layout: "split",
    align: "left",
    inner: [
      text(`<p><strong><a href="${home}">dan freder</a></strong></p>`),
      text(`<p><a href="${home}">work</a> <a href="${relativeTo(file, "benslop/about.html")}">about</a></p>`),
    ],
  });
  const footer = band({
    role: "footer",
    layout: "split",
    align: "left",
    inner: [text("<p>freder [dot] daniel [at] gmail [dotcom]</p>"), text("<p>Montréal</p>")],
  });
  return { header, footer };
}

async function benslopBlocks(file: string, source: Doc): Promise<Block[]> {
  const blocks: Block[] = [];
  const article = all(source, tag("article"))[0];
  if (article && hasClass(article, "work")) {
    for (const child of kids(article)) {
      if (child.tagName === "h1") blocks.push({ html: text(`<h1>${serialize(child)}</h1>`) });
      else if (hasClass(child, "meta")) blocks.push({ html: text(`<p>${serialize(child)}</p>`, undefined, "muted") });
      else if (hasClass(child, "sub")) blocks.push({ html: text(`<p><em>${serialize(child)}</em></p>`) });
      else if (hasClass(child, "text")) blocks.push({ html: text(serialize(child).trim()) });
      else if (hasClass(child, "media")) {
        for (const item of kids(child)) {
          if (hasClass(item, "video")) blocks.push({ html: await embedFor(attr(one(item, tag("iframe")), "src")!) });
          else if (hasClass(item, "grid")) blocks.push(...(await galleryBlocks(file, item, 9)));
          else if (hasClass(item, "stack")) {
            for (const link of kids(item)) blocks.push({ html: await imageBlock(file, one(link, tag("img")), link) });
          } else if (item.tagName === "a") blocks.push({ html: await imageBlock(file, one(item, tag("img")), item) });
          else throw new Error(`unhandled media <${item.tagName} class="${attr(item, "class")}"> in ${file}`);
        }
      } else throw new Error(`unhandled <${child.tagName} class="${attr(child, "class")}"> in ${file}`);
    }
    const links = all(one(source, (element) => element.tagName === "nav" && hasClass(element, "pager")), tag("a"));
    const side = (prefix: string) => {
      const link = links.find((a) => textOf(a).trim().startsWith(prefix) || textOf(a).trim().endsWith(prefix));
      return link ? { href: attr(link, "href")!, label: textOf(link).replace(/^← |→$/g, "").trim() } : undefined;
    };
    blocks.push({ html: pager({ prev: side("←"), next: side("→") }) });
    return blocks;
  }
  if (article && hasClass(article, "about")) {
    const img = one(article, tag("img"));
    const body = one(article, (element) => hasClass(element, "text"));
    const loud = kids(body).filter((p) => !hasClass(p, "quiet"));
    const quiet = kids(body).filter((p) => hasClass(p, "quiet"));
    blocks.push({
      html: grid({ cols: 2, columns: "minmax(0, 1fr) minmax(0, 2fr)", cells: [] }),
      cells: [
        [await imageBlock(file, img)],
        [text(loud.map((p) => `<p>${serialize(p)}</p>`).join("")), text(quiet.map((p) => `<p>${serialize(p)}</p>`).join(""), undefined, "muted")],
      ],
    });
    return blocks;
  }
  blocks.push({ html: text(`<p>${serialize(one(source, (element) => hasClass(element, "intro")))}</p>`) });
  for (const section of all(source, (element) => element.tagName === "section" && hasClass(element, "index"))) {
    const items = all(section, tag("li")).map((li) => {
      const link = one(li, tag("a"));
      const title = serialize(one(li, (element) => hasClass(element, "title")));
      const year = serialize(one(li, (element) => hasClass(element, "year")));
      return `<li><a href="${escapeHtml(attr(link, "href")!)}">${title.replace(/<span class="ext">(.*?)<\/span>/, "$1")}</a> <small>${year}</small></li>`;
    });
    blocks.push({ html: text(`<h2>${serialize(one(section, tag("h2")))}</h2><ul>${items.join("")}</ul>`) });
  }
  return blocks;
}

async function buildBenslop(file: string) {
  const source = await readOriginal(file);
  const { header, footer } = benslopChrome(file);
  const description = attr(one(source, (element) => element.tagName === "meta" && attr(element, "name") === "description"), "content");
  const template = page({
    title: textOf(one(source, tag("title"))),
    description,
    cssHref: relativeTo(file, "site.css"),
    themeHref: relativeTo(file, "theme.css"),
    jsHref: relativeTo(file, "site.js"),
    iconHref: relativeTo(file, icon),
    header,
    main: [band({ inner: [text("<p>New page</p>")] })],
    footer,
  });
  await post("tabs", { op: "add", label: file, href: file, template });
  await post("tabs", { op: "remove", href: file });
  await remove(file, (doc) => one(doc, (element) => element.tagName === "nav" && attr(element, "data-block") === "tabs"));
  await addStyle(file, benslopTheme);
  await addBand(file, { align: "left" }, await benslopBlocks(file, source));
  await remove(file, (doc) => kids(mainOf(doc))[0]!);
  await fixTitles(file, source);
}

async function startEditor(): Promise<{ stop: () => void }> {
  const created = Bun.spawnSync(["bun", cli, "new", root, "--name", "dan freder"], { stdout: "pipe", stderr: "pipe" });
  if (created.exitCode !== 0) throw new Error(`pinedan new failed: ${created.stderr}`);
  console.log(created.stdout.toString().trim());
  const editor = Bun.spawn(["bun", cli, root, "--no-open"], { env: { ...Bun.env, PORT: "0" }, stdout: "pipe", stderr: "inherit" });
  const reader = editor.stdout.getReader();
  let seen = "";
  while (!/at (http\S+?)__pinedan\//.test(seen)) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`editor exited: ${seen}`);
    seen += new TextDecoder().decode(value);
  }
  base = /at (http\S+?)__pinedan\//.exec(seen)![1]!;
  return { stop: () => editor.kill() };
}

async function rebuild() {
  const home = "index.html";
  const homeSource = await readOriginal(home);
  await addStyle(home, classicTheme);
  await insert(home, headOf, "append", `<meta name="description" content="${escapeHtml(attr(one(homeSource, (e) => attr(e, "name") === "description"), "content")!).replace(/"/g, "&quot;")}">`);
  icon = await upload("favicon.svg", home);
  await edits(home, (doc) => {
    const header = one(doc, tag("header"));
    const name = one(header, tag("a"));
    return [
      { kind: "texts", id: pd(one(doc, tag("title"))), texts: [textOf(one(homeSource, tag("title")))] },
      { kind: "attribute", id: pd(one(doc, (e) => e.tagName === "link" && attr(e, "rel") === "icon")), name: "href", value: icon },
      { kind: "attribute", id: pd(header), name: "data-layout", value: null },
      { kind: "attribute", id: pd(header), name: "data-align", value: "center" },
      { kind: "texts", id: pd(name), texts: ["dan freder"] },
    ];
  });
  await structure(home, (doc) => ({ kind: "style", id: pd(one(doc, tag("header"))), prop: "--band-h", value: null }));
  await remove(home, (doc) => one(doc, tag("footer")));
  await post("tabs", { op: "rename", href: "index.html", label: "installation" });
  for (const { href, label } of classicPages.slice(1)) {
    const source = await readOriginal(href);
    const template = page({
      title: textOf(one(source, tag("title"))),
      description: attr(one(source, (e) => attr(e, "name") === "description"), "content"),
      cssHref: "site.css",
      themeHref: "theme.css",
      jsHref: "site.js",
      iconHref: icon,
      header: classicHeader(),
      main: [band({ inner: [text("<p>New page</p>")] })],
    });
    await post("tabs", { op: "add", label, href, template });
    await addStyle(href, classicTheme);
  }
  for (const { href } of classicPages) {
    await buildClassic(href);
    await remove(href, (doc) => kids(mainOf(doc))[0]!);
  }
  const benslop = ["benslop/index.html", "benslop/about.html", ...(await readdir(join(original, "benslop/work"))).sort().map((name) => `benslop/work/${name}`)];
  for (const file of benslop) {
    await buildBenslop(file);
    console.log(`built ${file}`);
  }
  return [...classicPages.map((tab) => tab.href), ...benslop];
}

const blockTags = new Set(["p", "div", "h1", "h2", "h3", "li", "ul", "figure", "figcaption", "section", "article", "nav", "br", "span", "a"]);

function spacedText(node: Node): string {
  if (node.nodeName === "#text") return (node as DefaultTreeAdapterMap["textNode"]).value;
  const inner = "childNodes" in node ? node.childNodes.map(spacedText).join("") : "";
  return isElement(node) && blockTags.has(node.tagName) ? ` ${inner} ` : inner;
}

function words(html: string): Set<string> {
  const doc = parse(html);
  const main = all(doc, tag("main"))[0];
  return new Set(
    spacedText(main ?? doc)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
}

async function compare(pages: string[]) {
  const rows = [];
  for (const file of pages) {
    const [before, after] = await Promise.all([Bun.file(join(original, file)).text(), Bun.file(join(root, file)).text()]);
    const count = (html: string, name: string) => all(parse(html), tag(name)).length;
    const a = words(before);
    const b = words(after);
    const shared = [...a].filter((word) => b.has(word)).length;
    const row = {
      file,
      iframes: `${count(before, "iframe")}/${count(after, "iframe")}`,
      images: `${count(before, "img")}/${count(after, "img")}`,
      words: Number((shared / new Set([...a, ...b]).size).toFixed(3)),
      missing: [...a].filter((word) => !b.has(word)).slice(0, 8),
      extra: [...b].filter((word) => !a.has(word)).slice(0, 8),
    };
    if (count(before, "iframe") !== count(after, "iframe")) problems.push(`${file}: iframes ${row.iframes}`);
    if (count(before, "img") !== count(after, "img")) problems.push(`${file}: images ${row.images}`);
    if (row.words < 0.95) problems.push(`${file}: word overlap ${row.words}`);
    rows.push(row);
  }
  return rows;
}

function checkLinks(): string {
  const result = Bun.spawnSync(["bun", "scripts/check.ts", "."], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const output = `${result.stdout}${result.stderr}`.trim();
  if (result.exitCode !== 0) problems.push(`check.ts failed:\n${output}`);
  return output;
}

const presets = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "390x844", width: 390, height: 844 },
  { name: "412x924", width: 412, height: 924 },
];

function staticServer(dir: string) {
  return Bun.serve({
    port: 0,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      const file = Bun.file(join(dir, path.endsWith("/") ? `${path}index.html` : path));
      return (await file.exists()) ? new Response(file) : new Response("not found", { status: 404 });
    },
  });
}

const shotName = (file: string, side: string, preset: string) => `${file.replace(/\.html$/, "").replace(/\//g, "__")}--${preset}--${side}.png`;

async function screenshots(pages: string[]) {
  await mkdir(out, { recursive: true });
  const servers = { original: staticServer(original), rebuilt: staticServer(root) };
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const preset of presets) {
      const context = await browser.newContext({ viewport: { width: preset.width, height: preset.height } });
      await context.route(/youtube/, (route) => route.abort());
      const tab = await context.newPage();
      for (const file of pages) {
        for (const [side, server] of Object.entries(servers)) {
          await tab.goto(new URL(file, server.url).href, { waitUntil: "load" });
          await tab.evaluate(async () => {
            for (const img of document.images) img.loading = "eager";
            await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
            await document.fonts.ready;
          });
          if (side === "rebuilt") {
            const scroll = await tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (scroll > 0) problems.push(`${file} @ ${preset.name}: horizontal scroll ${scroll}px`);
          }
          await tab.screenshot({ path: join(out, shotName(file, side, preset.name)), fullPage: true });
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    servers.original.stop();
    servers.rebuilt.stop();
  }
}

function contactSheet(pages: string[], rows: Awaited<ReturnType<typeof compare>>, check: string) {
  const table = rows
    .map((row) => `<tr><td><a href="#${encodeURIComponent(row.file)}">${row.file}</a></td><td>${row.iframes}</td><td>${row.images}</td><td>${row.words}</td></tr>`)
    .join("");
  const sections = pages
    .map((file) => {
      const shots = presets
        .map(
          (preset) => `<h3>${preset.name}</h3><div class="pair"><figure><figcaption>original</figcaption><img src="${shotName(file, "original", preset.name)}" loading="lazy"></figure><figure><figcaption>rebuilt</figcaption><img src="${shotName(file, "rebuilt", preset.name)}" loading="lazy"></figure></div>`,
        )
        .join("");
      return `<section id="${encodeURIComponent(file)}"><h2>${file}</h2>${shots}</section>`;
    })
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>pinedan rebuild contact sheet</title>
<style>
body { margin: 0 auto; max-width: 1600px; padding: 24px; font: 14px/1.4 system-ui, sans-serif; color: #161616; background: #fafafa; }
table { border-collapse: collapse; } td, th { padding: 2px 10px; border-bottom: 1px solid #ddd; text-align: left; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
figure { margin: 0; } figcaption { color: #666; } img { width: 100%; border: 1px solid #ccc; background: #fff; }
pre { white-space: pre-wrap; background: #fff; padding: 8px; }
</style>
</head>
<body>
<h1>pinedan rebuild of danielfreder.com</h1>
<p>Left: Dan's site. Right: rebuilt from <code>pinedan new</code> through the editor API only.</p>
<table><tr><th>page</th><th>iframes orig/rebuilt</th><th>images orig/rebuilt</th><th>word overlap</th></tr>${table}</table>
<h2>check.ts</h2><pre>${escapeHtml(check)}</pre>
<h2>problems</h2><pre>${escapeHtml(problems.join("\n") || "none")}</pre>
${sections}
</body>
</html>
`;
}

const editor = await startEditor();
let pages: string[] = [];
try {
  pages = await rebuild();
} finally {
  editor.stop();
}
console.log(`api calls: ${JSON.stringify(stats)}`);
await mkdir(join(root, "scripts"), { recursive: true });
await cp(join(danRepo, "scripts/check.ts"), join(root, "scripts/check.ts"));
const check = checkLinks();
console.log(check);
const rows = await compare(pages);
console.table(rows.map(({ missing, extra, ...row }) => row));
if (!Bun.env.NO_SHOTS) await screenshots(pages);
await Bun.write(join(out, "index.html"), contactSheet(pages, rows, check));
await Bun.write(join(out, "compare.json"), JSON.stringify({ site: root, stats, rows, problems }, null, 2));
console.log(`rebuilt site: ${root}\ncontact sheet: ${join(out, "index.html")}`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
