import { api } from "../api.ts";
import { attachEditing } from "../editing.ts";

const css = `
:host { all: initial; }
.pill {
  position: fixed;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-radius: 999px;
  background: #18181b;
  color: #f4f4f5;
  font: 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
}
.logo { padding: 0 10px 0 8px; font-weight: 600; }
button {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 999px;
  padding: 7px 12px;
  cursor: pointer;
}
button:hover { background: #3f3f46; }
button.on { background: #2563eb; }
.message {
  position: fixed;
  bottom: 70px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483647;
  padding: 8px 14px;
  border-radius: 8px;
  background: #18181b;
  color: #f4f4f5;
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, sans-serif;
}
.message.error { background: #dc2626; }
.drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(560px, 90vw);
  z-index: 2147483646;
  overflow: auto;
  background: #fafafa;
  color: #18181b;
  border-left: 1px solid #e4e4e7;
  font: 12px/1.5 ui-monospace, Menlo, monospace;
  padding: 12px 0 80px;
}
.line { white-space: pre-wrap; word-break: break-all; padding: 0 12px; }
.add { background: #dcfce7; }
.del { background: #fee2e2; }
.hunk { color: #71717a; }
.empty { color: #71717a; padding: 0 12px; }
`;

const storageKey = "pinedan:editing";

function remembered(): boolean {
  try {
    return sessionStorage.getItem(storageKey) !== "off";
  } catch {
    return true;
  }
}

function remember(on: boolean) {
  try {
    sessionStorage.setItem(storageKey, on ? "on" : "off");
  } catch {}
}

const host = document.createElement("pinedan-overlay");
const shadow = host.attachShadow({ mode: "open" });
shadow.innerHTML = `
<style>${css}</style>
<div class="pill">
  <span class="logo">pinedan</span>
  <button class="toggle" title="Cmd+E"></button>
  <button class="undo" title="Cmd+Z">Undo</button>
  <button class="changes">Changes</button>
</div>
`;
document.body.append(host);

const toggle = shadow.querySelector<HTMLButtonElement>(".toggle")!;
const changes = shadow.querySelector<HTMLButtonElement>(".changes")!;
let on = remembered();
let drawer: HTMLElement | null = null;
let messageTimer: ReturnType<typeof setTimeout> | undefined;

function say(text: string, error = false) {
  shadow.querySelector(".message")?.remove();
  const message = document.createElement("div");
  message.className = `message${error ? " error" : ""}`;
  message.textContent = text;
  shadow.append(message);
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => message.remove(), error ? 5000 : 1500);
}

async function refreshChanges() {
  const diff = await api.diff().catch(() => "");
  const count = [...diff.matchAll(/^\+\+\+ b\//gm)].length;
  changes.textContent = count ? `Changes (${count})` : "Changes";
  if (drawer) renderDiff(drawer, diff);
}

function renderDiff(target: HTMLElement, diff: string) {
  target.replaceChildren(
    ...(diff
      ? diff.split("\n").map((line) => {
          const row = document.createElement("div");
          const kind = line.startsWith("+++") || line.startsWith("---") ? "" : line[0] === "+" ? "add" : line[0] === "-" ? "del" : line.startsWith("@@") ? "hunk" : "";
          row.className = `line ${kind}`;
          row.textContent = line || " ";
          return row;
        })
      : [Object.assign(document.createElement("p"), { className: "empty", textContent: "No changes since the last commit." })]),
  );
}

const editing = attachEditing(document, {
  onSaved: (text) => {
    say(text);
    void refreshChanges();
  },
  onError: (text) => say(text, true),
});

function setOn(next: boolean) {
  on = next;
  remember(next);
  toggle.textContent = next ? "Editing" : "Edit";
  toggle.classList.toggle("on", next);
  editing.setEnabled(next);
}

async function undo() {
  try {
    const result = await api.undo();
    if (!result) return say("Nothing to undo");
    location.href = `/${result.file}`;
  } catch (error) {
    say((error as Error).message, true);
  }
}

toggle.addEventListener("click", () => setOn(!on));
shadow.querySelector(".undo")!.addEventListener("click", () => void undo());
changes.addEventListener("click", () => {
  if (drawer) {
    drawer.remove();
    drawer = null;
    return;
  }
  drawer = document.createElement("div");
  drawer.className = "drawer";
  shadow.prepend(drawer);
  void refreshChanges();
});

document.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey)) return;
  if (event.key === "e") {
    event.preventDefault();
    setOn(!on);
  } else if (event.key === "z" && !event.shiftKey && !(event.target as HTMLElement | null)?.isContentEditable) {
    event.preventDefault();
    void undo();
  }
});

setOn(on);
void refreshChanges();
