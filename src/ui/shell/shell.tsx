import { render } from "preact";
import { signal } from "@preact/signals";
import { api, fileOf, type EditBody } from "../api.ts";
import { relativePath, youtubeId } from "../links.ts";
import { attachSelecting, describe, setText, type Selecting, type Selection } from "../selecting.ts";

type Mode = "edit" | "browse";
type Width = "full" | "phone";

const mode = signal<Mode>("edit");
const width = signal<Width>("full");
const pages = signal<string[]>([]);
const images = signal<string[]>([]);
const page = signal(new URLSearchParams(location.search).get("page") ?? "index.html");
const selection = signal<Selection | null>(null);
const picking = signal(false);
const imageFilter = signal("");
const toast = signal<{ text: string; error: boolean } | null>(null);
const diff = signal("");
const showDiff = signal(false);

let frame: HTMLIFrameElement | null = null;
let selecting: Selecting | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function say(text: string, error = false) {
  toast.value = { text, error };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), error ? 5000 : 1500);
}

async function refreshDiff() {
  diff.value = await api.diff().catch(() => "");
}

function openPage(next: string) {
  page.value = next;
  history.replaceState(null, "", `?page=${encodeURIComponent(next)}`);
  if (frame) frame.src = `/${next}`;
}

function frameLoaded() {
  const document = frame?.contentDocument;
  if (!document) return;
  page.value = fileOf(document.location);
  history.replaceState(null, "", `?page=${encodeURIComponent(page.value)}`);
  selection.value = null;
  selecting = attachSelecting(document, (next) => {
    selection.value = next;
    picking.value = false;
  });
  selecting.setEnabled(mode.value === "edit");
  document.addEventListener("keydown", hotkeys);
}

async function save(changes: EditBody[]) {
  const document = frame?.contentDocument;
  if (!document) return;
  const root = document.documentElement;
  try {
    const result = await api.edits(fileOf(document.location), root.dataset.pdHash!, changes);
    root.dataset.pdHash = result.hash;
    say("Saved");
    void refreshDiff();
  } catch (error) {
    say((error as Error).message, true);
    frame?.contentWindow?.location.reload();
  }
}

function setMode(next: Mode) {
  mode.value = next;
  selecting?.setEnabled(next === "edit");
}

async function undo() {
  try {
    const result = await api.undo();
    if (!result) return say("Nothing to undo");
    say("Undone");
    if (result.file === page.value) frame?.contentWindow?.location.reload();
    else openPage(result.file);
    void refreshDiff();
  } catch (error) {
    say((error as Error).message, true);
  }
}

function hotkeys(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  const typing = target?.closest?.("input, textarea, select") || target?.isContentEditable;
  if ((event.metaKey || event.ctrlKey) && event.key === "z" && !event.shiftKey && !typing) {
    event.preventDefault();
    void undo();
  } else if (event.key === "Escape" && selection.value) {
    event.preventDefault();
    const parent = selection.value.element.parentElement?.closest<HTMLElement>("[data-pd]");
    selecting?.select(parent && parent.tagName !== "BODY" && parent.tagName !== "HTML" ? parent : null);
  }
}

function refresh() {
  if (selection.value) selection.value = describe(selection.value.element);
}

function TextFields({ current }: { current: Selection }) {
  if (!current.pieces.length) return null;
  return (
    <section>
      <h3>Text</h3>
      {current.pieces.map((piece) => (
        <label class="field" key={`${current.id}-${piece.index}`}>
          {piece.inside.length > 0 && (
            <span class="chips">
              {piece.inside.map((tag) => (
                <span class="chip">{tag}</span>
              ))}
            </span>
          )}
          <textarea
            rows={Math.min(8, Math.max(1, Math.ceil(piece.text.length / 38)))}
            value={piece.text}
            onInput={(event) => setText(current.element, piece.index, event.currentTarget.value)}
            onChange={() => void save([{ kind: "texts", id: current.id, texts: describe(current.element).texts }])}
          />
        </label>
      ))}
    </section>
  );
}

function LinkFields({ current }: { current: Selection }) {
  if (!current.links.length) return null;
  return (
    <section>
      <h3>Links</h3>
      {current.links.map((link) => (
        <label class="field" key={link.id}>
          <span class="hint">{link.text || "link"}</span>
          <input
            value={link.href}
            onChange={(event) => {
              const href = event.currentTarget.value;
              current.element.ownerDocument.querySelector(`[data-pd="${link.id}"]`)?.setAttribute("href", href);
              void save([{ kind: "attribute", id: link.id, name: "href", value: href }]);
            }}
          />
        </label>
      ))}
    </section>
  );
}

function ImageFields({ current }: { current: Selection }) {
  const src = current.attributes.src ?? "";
  const choose = (image: string) => {
    const next = relativePath(page.value, image);
    const changes: EditBody[] = [{ kind: "attribute", id: current.id, name: "src", value: next }];
    current.element.setAttribute("src", next);
    if (current.parentLink?.href === src) {
      changes.push({ kind: "attribute", id: current.parentLink.id, name: "href", value: next });
      current.element.parentElement?.closest("a")?.setAttribute("href", next);
    }
    picking.value = false;
    void save(changes);
    refresh();
  };
  const filtered = images.value.filter((image) => image.includes(imageFilter.value));
  return (
    <section>
      <h3>Image</h3>
      <img class="preview" src={(current.element as HTMLImageElement).currentSrc || src} alt="" />
      <label class="field">
        <span class="hint">Description (alt text)</span>
        <input
          value={current.attributes.alt ?? ""}
          onChange={(event) => {
            const alt = event.currentTarget.value;
            current.element.setAttribute("alt", alt);
            void save([{ kind: "attribute", id: current.id, name: "alt", value: alt }]);
          }}
        />
      </label>
      <button onClick={() => (picking.value = !picking.value)}>{picking.value ? "Cancel" : "Replace image…"}</button>
      {picking.value && (
        <div class="picker">
          <input placeholder="Filter images" value={imageFilter.value} onInput={(event) => (imageFilter.value = event.currentTarget.value)} />
          <div class="thumbs">
            {filtered.map((image) => (
              <button class="thumb" title={image} onClick={() => choose(image)}>
                <img src={`/${image}`} loading="lazy" alt={image} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function VideoFields({ current }: { current: Selection }) {
  const src = current.attributes.src ?? "";
  const id = youtubeId(src);
  return (
    <section>
      <h3>Video</h3>
      <label class="field">
        <span class="hint">YouTube link (paste any YouTube URL)</span>
        <input
          value={id ? `https://www.youtube.com/watch?v=${id}` : src}
          onChange={(event) => {
            const next = youtubeId(event.currentTarget.value);
            if (!next || !id) return say("That doesn't look like a YouTube link", true);
            const value = src.replace(id, next);
            current.element.setAttribute("src", value);
            void save([{ kind: "attribute", id: current.id, name: "src", value }]);
            refresh();
          }}
        />
      </label>
      <label class="field">
        <span class="hint">Title</span>
        <input
          value={current.attributes.title ?? ""}
          onChange={(event) => {
            const title = event.currentTarget.value;
            current.element.setAttribute("title", title);
            void save([{ kind: "attribute", id: current.id, name: "title", value: title }]);
          }}
        />
      </label>
    </section>
  );
}

function Panel() {
  const current = selection.value;
  if (mode.value === "browse")
    return (
      <aside class="panel">
        <p class="empty">Browsing. Links work normally. Switch to Edit to change things.</p>
      </aside>
    );
  if (!current)
    return (
      <aside class="panel">
        <p class="empty">Click anything on the page to edit it.</p>
      </aside>
    );
  return (
    <aside class="panel">
      <header class="panel-head">
        <strong>{current.label}</strong>
        <span class="hint">Esc selects the surrounding block</span>
      </header>
      {current.kind === "image" && <ImageFields current={current} />}
      {current.kind === "video" && <VideoFields current={current} />}
      <TextFields current={current} />
      <LinkFields current={current} />
    </aside>
  );
}

function DiffLine({ line }: { line: string }) {
  const kind =
    line.startsWith("+++") || line.startsWith("---")
      ? "file"
      : line[0] === "+"
        ? "add"
        : line[0] === "-"
          ? "del"
          : line.startsWith("@@")
            ? "hunk"
            : "";
  return <div class={`line ${kind}`}>{line || " "}</div>;
}

function App() {
  const files = [...diff.value.matchAll(/^\+\+\+ b\/(.+)$/gm)].length;
  return (
    <div class={`app ${showDiff.value ? "with-diff" : ""}`}>
      <header class="bar">
        <strong class="logo">pinedan</strong>
        <select value={page.value} onChange={(event) => openPage(event.currentTarget.value)}>
          {pages.value.map((name) => (
            <option value={name}>{name}</option>
          ))}
        </select>
        <div class="segmented">
          <button class={mode.value === "edit" ? "on" : ""} onClick={() => setMode("edit")}>
            Edit
          </button>
          <button class={mode.value === "browse" ? "on" : ""} onClick={() => setMode("browse")}>
            Browse
          </button>
        </div>
        <div class="segmented">
          <button class={width.value === "full" ? "on" : ""} onClick={() => (width.value = "full")}>
            Desktop
          </button>
          <button class={width.value === "phone" ? "on" : ""} onClick={() => (width.value = "phone")}>
            Phone
          </button>
        </div>
        <span class="spacer" />
        <button onClick={undo} title="Cmd+Z">
          Undo
        </button>
        <button class={showDiff.value ? "on" : ""} onClick={() => (showDiff.value = !showDiff.value)}>
          Changes{files ? ` (${files})` : ""}
        </button>
      </header>
      <main class="stage">
        <iframe
          ref={(element) => {
            frame = element;
          }}
          class={width.value}
          src={`/${page.value}`}
          onLoad={frameLoaded}
          title="site"
        />
      </main>
      <Panel />
      {showDiff.value && (
        <aside class="diff">
          {diff.value ? diff.value.split("\n").map((line) => <DiffLine line={line} />) : <p class="empty">No changes since the last commit.</p>}
        </aside>
      )}
      {toast.value && <div class={`toast ${toast.value.error ? "error" : ""}`}>{toast.value.text}</div>}
    </div>
  );
}

addEventListener("keydown", hotkeys);
render(<App />, document.getElementById("app")!);
[pages.value, images.value] = await Promise.all([api.pages(), api.images()]);
void refreshDiff();
