import { render } from "preact";
import { signal } from "@preact/signals";
import { api, fileOf } from "../api.ts";
import { attachEditing, type Editing } from "../editing.ts";

type Mode = "edit" | "browse";
type Width = "full" | "phone";

const mode = signal<Mode>("edit");
const width = signal<Width>("full");
const pages = signal<string[]>([]);
const page = signal(new URLSearchParams(location.search).get("page") ?? "index.html");
const toast = signal<{ text: string; error: boolean } | null>(null);
const diff = signal("");
const showDiff = signal(false);

let frame: HTMLIFrameElement | null = null;
let editing: Editing | null = null;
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
  editing = attachEditing(document, {
    onSaved: (text) => {
      say(text);
      void refreshDiff();
    },
    onError: (text) => say(text, true),
  });
  editing.setEnabled(mode.value === "edit");
  document.addEventListener("keydown", undoHotkey);
}

function setMode(next: Mode) {
  mode.value = next;
  editing?.setEnabled(next === "edit");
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

function changedFiles(text: string): string[] {
  return [...text.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((match) => match[1]!);
}

function DiffLine({ line }: { line: string }) {
  const kind = line.startsWith("+++") || line.startsWith("---") ? "file" : line[0] === "+" ? "add" : line[0] === "-" ? "del" : line.startsWith("@@") ? "hunk" : "";
  return <div class={`line ${kind}`}>{line || " "}</div>;
}

function App() {
  const files = changedFiles(diff.value);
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
          <button class={mode.value === "edit" ? "on" : ""} onClick={() => setMode("edit")}>Edit</button>
          <button class={mode.value === "browse" ? "on" : ""} onClick={() => setMode("browse")}>Browse</button>
        </div>
        <div class="segmented">
          <button class={width.value === "full" ? "on" : ""} onClick={() => (width.value = "full")}>Desktop</button>
          <button class={width.value === "phone" ? "on" : ""} onClick={() => (width.value = "phone")}>Phone</button>
        </div>
        <span class="spacer" />
        <button onClick={undo} title="Cmd+Z">Undo</button>
        <button class={showDiff.value ? "on" : ""} onClick={() => (showDiff.value = !showDiff.value)}>
          Changes{files.length ? ` (${files.length})` : ""}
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
      {showDiff.value && (
        <aside class="diff">
          {diff.value ? diff.value.split("\n").map((line) => <DiffLine line={line} />) : <p class="empty">No changes since the last commit.</p>}
        </aside>
      )}
      {toast.value && <div class={`toast ${toast.value.error ? "error" : ""}`}>{toast.value.text}</div>}
    </div>
  );
}

function undoHotkey(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  if (target?.isContentEditable) return;
  if ((event.metaKey || event.ctrlKey) && event.key === "z" && !event.shiftKey) {
    event.preventDefault();
    void undo();
  }
}

addEventListener("keydown", undoHotkey);

render(<App />, document.getElementById("app")!);
pages.value = await api.pages();
void refreshDiff();
