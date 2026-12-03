import { render } from "preact";
import { effect, signal } from "@preact/signals";
import { ChevronDown, CircleHelp, Command as CommandIcon, GitCompare, Laptop, Maximize2, Monitor, MousePointer2, Pencil, Smartphone, TabletSmartphone, Undo2, type IconNode } from "lucide";
import { AdoptDialog } from "../adopt/adopt.tsx";
import { registerAdopt } from "../adopt/plan.ts";
import { api, fileOf } from "../api.ts";
import { attachEditing, type Editing } from "../editing.ts";
import { registerCommand, runCommand } from "../commands.ts";
import { devices, fitDevice, fitLabel, type Device } from "../devices.ts";
import { describeControl, describeTarget, hint } from "../hint.ts";
import { formatKeys, isTyping, keyCommand } from "../keymap.ts";
import { ancestry, crumbLabel, select, selectParent, selected } from "../selection.ts";
import { connectHost } from "../host.ts";
import { attachMedia, guardShellDrops, handlePaste, setBrowsing } from "../media/frame.ts";
import { Inspector } from "../media/inspector.tsx";
import { MediaButton, MediaLayer } from "../media/media.tsx";
import { TabsButton, loadTabs } from "../pages/tabs.tsx";
import { PublishButton, refreshPublishSoon, startPublishPolling } from "../publish/publish.tsx";
import { attachStructure } from "../structure/attach.ts";
import { registerStructureCommands } from "../structure/commands.ts";
import { connect, trackRequests } from "../structure/ops.ts";
import { StructureOverlay } from "../structure/overlay.tsx";
import { Icon } from "./icon.tsx";
import { Palette, mac, paletteMode, togglePalette } from "./palette.tsx";
import { refreshTheme, registerTheme } from "../theme/model.ts";
import { ThemeButton } from "../theme/theme.tsx";

type Mode = "edit" | "browse";

const mode = signal<Mode>("edit");
const device = signal<Device>(devices[0]!);
const stageSize = signal({ width: 0, height: 0 });
const pages = signal<string[]>([]);
const page = signal(new URLSearchParams(location.search).get("page") ?? "index.html");
const toast = signal<{ text: string; error: boolean } | null>(null);
const diff = signal("");
const showDiff = signal(false);

const deviceIcons: Record<string, IconNode> = {
  responsive: Maximize2,
  desktop: Monitor,
  laptop: Laptop,
  iphone: Smartphone,
  pixel: TabletSmartphone,
};

let frame: HTMLIFrameElement | null = null;
let editing: Editing | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let keepScroll: { file: string; y: number } | null = null;

const stageObserver = new ResizeObserver(([entry]) => {
  const box = entry!.contentRect;
  stageSize.value = { width: box.width, height: box.height };
});

function observeStage(element: HTMLElement | null) {
  if (element) stageObserver.observe(element);
}

function say(text: string, error = false) {
  toast.value = { text, error };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), error ? 5000 : 1500);
}

async function refreshDiff() {
  refreshPublishSoon();
  diff.value = await api.diff().catch(() => "");
}

async function refreshPages() {
  pages.value = await api.pages();
}

function openPage(next: string) {
  page.value = next;
  history.replaceState(null, "", `?page=${encodeURIComponent(next)}`);
  if (frame) frame.src = `/${next}`;
}

function reloadPage() {
  const view = frame?.contentWindow;
  if (view) keepScroll = { file: page.value, y: view.scrollY };
  view?.location.reload();
}

function frameLoaded() {
  const document = frame?.contentDocument;
  if (!document) return;
  const file = fileOf(document.location);
  const keep = file === page.value ? selected.peek()?.dataset.pd : undefined;
  page.value = file;
  history.replaceState(null, "", `?page=${encodeURIComponent(file)}`);
  editing = attachEditing(document, {
    onSaved: (text) => {
      say(text);
      void refreshDiff();
    },
    onError: (text) => say(text, true),
    onSelect: select,
    onReload: reloadPage,
    frame: frame ?? undefined,
  });
  editing.setEnabled(mode.value === "edit");
  attachMedia(document);
  setBrowsing(document, mode.value === "browse");
  if (keepScroll?.file === file) document.defaultView?.scrollTo(0, keepScroll.y);
  keepScroll = null;
  select(keep && mode.value === "edit" ? document.querySelector<HTMLElement>(`[data-pd="${keep}"]`) : null);
  attachStructure(document);
  document.addEventListener("keydown", hotkey);
  document.addEventListener("mouseover", (event) => {
    hint.value = mode.peek() === "edit" && (event.target as Node).nodeType === 1 ? describeTarget(event.target as Element) : "";
  });
  document.addEventListener("mouseleave", () => (hint.value = ""));
}

function setMode(next: Mode) {
  mode.value = next;
  editing?.setEnabled(next === "edit");
  setBrowsing(frame?.contentDocument ?? null, next === "browse");
  if (next === "browse") select(null);
}

async function undo() {
  try {
    const result = await api.undo();
    if (!result) return say("Nothing to undo");
    say("Undone");
    if (result.file === page.value) reloadPage();
    else openPage(result.file);
    void refreshDiff();
    void loadTabs();
    void refreshTheme();
  } catch (error) {
    say((error as Error).message, true);
  }
}

function changedFiles(text: string): string[] {
  return [...text.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((match) => match[1]!);
}

function tip(title: string, keys?: string) {
  return keys ? `${title} (${formatKeys(keys, mac)})` : title;
}

function IconButton({ icon, label, keys, on, onClick, badge, help }: { icon: IconNode; label: string; keys?: string; on?: boolean; onClick: () => void; badge?: number; help?: string }) {
  const title = tip(label, keys);
  return (
    <button class={`icon ${on ? "on" : ""}`} title={title} aria-label={title} aria-pressed={on} data-help={help ? `${title}: ${help}` : title} onClick={onClick}>
      <Icon node={icon} />
      {badge ? <span class="badge">{badge}</span> : null}
    </button>
  );
}

function DiffLine({ line }: { line: string }) {
  const kind = line.startsWith("+++") || line.startsWith("---") ? "file" : line[0] === "+" ? "add" : line[0] === "-" ? "del" : line.startsWith("@@") ? "hunk" : "";
  return <div class={`line ${kind}`}>{line || " "}</div>;
}

function Toolbar() {
  const files = changedFiles(diff.value);
  return (
    <header class="bar">
      <div class="bar-left">
        <label class="picker" title="Page">
          <select aria-label="Page" value={page.value} onChange={(event) => openPage(event.currentTarget.value)}>
            {pages.value.map((name) => (
              <option value={name}>{name}</option>
            ))}
          </select>
          <Icon node={ChevronDown} size={14} />
        </label>
        <TabsButton />
        <div class="group">
          <IconButton icon={Pencil} label="Edit" keys="E" help="click things on the page to select and change them" on={mode.value === "edit"} onClick={() => setMode("edit")} />
          <IconButton icon={MousePointer2} label="Browse" keys="E" help="use the site normally; links work" on={mode.value === "browse"} onClick={() => setMode("browse")} />
        </div>
      </div>
      <div class="group devices">
        {devices.map((each, index) => (
          <IconButton
            icon={deviceIcons[each.id]!}
            label={each.width ? `${each.name} ${each.width}×${each.height}` : each.name}
            keys={String(index + 1)}
            help={each.width ? "preview the page at this screen size" : "preview at whatever size the window is"}
            on={device.value.id === each.id}
            onClick={() => (device.value = each)}
          />
        ))}
      </div>
      <div class="bar-right">
        <MediaButton />
        <ThemeButton />
        <IconButton icon={Undo2} label="Undo" keys="Mod+Z" help="take back the last saved change" onClick={undo} />
        <IconButton icon={GitCompare} label="Changes" help="show exactly what changed in the files since the last publish" on={showDiff.value} badge={files.length} onClick={() => (showDiff.value = !showDiff.value)} />
        <IconButton icon={CommandIcon} label="Commands" keys="Mod+K" help="search every action by name" onClick={() => togglePalette()} />
        <PublishButton />
        <IconButton icon={CircleHelp} label="Keyboard shortcuts" keys="Mod+/" help="every key the editor understands" on={paletteMode.value === "help"} onClick={() => togglePalette("help")} />
      </div>
    </header>
  );
}

function Stage() {
  const fit = fitDevice(device.value, stageSize.value);
  const responsive = !device.value.width;
  return (
    <main
      class="stage"
      ref={observeStage}
    >
      <div class={`viewport ${responsive ? "responsive" : ""}`} style={responsive ? {} : { width: `${fit.width * fit.scale}px`, height: `${fit.height * fit.scale}px` }}>
        <iframe
          ref={(element) => void (frame = element)}
          src={`/${page.value}`}
          onLoad={frameLoaded}
          title="site"
          style={responsive ? {} : { width: `${fit.width}px`, height: `${fit.height}px`, transform: `scale(${fit.scale})` }}
        />
      </div>
      <StructureOverlay enabled={mode.value === "edit"} />
    </main>
  );
}

function Status() {
  const element = selected.value;
  const chain = element?.isConnected ? ancestry(element) : [];
  return (
    <footer class="status">
      <nav class="crumbs" aria-label="Selection">
        {chain.length ? (
          chain.map((each, index) => (
            <>
              {index > 0 && <span class="sep">›</span>}
              <button class={each === element ? "current" : ""} title={`Select ${crumbLabel(each)}`} onClick={() => select(each)}>
                {crumbLabel(each)}
              </button>
            </>
          ))
        ) : (
          <span class="muted">{mode.value === "edit" ? "Click a block to select it" : "Browsing"}</span>
        )}
      </nav>
      <span class="hint" aria-live="polite">{hint.value}</span>
      <span class="size">{fitLabel(fitDevice(device.value, stageSize.value))}</span>
    </footer>
  );
}

function App() {
  return (
    <div class={`app ${showDiff.value ? "with-diff" : ""}`}>
      <Toolbar />
      <Stage />
      <Status />
      {showDiff.value && (
        <aside class="diff">
          {diff.value ? diff.value.split("\n").map((line) => <DiffLine line={line} />) : <p class="empty">No changes since the last commit.</p>}
        </aside>
      )}
      <Inspector />
      <MediaLayer />
      <Palette />
      <AdoptDialog />
      {toast.value && <div class={`toast ${toast.value.error ? "error" : ""}`}>{toast.value.text}</div>}
    </div>
  );
}

function hotkey(event: KeyboardEvent) {
  const id = keyCommand(event, isTyping(event.target));
  if (!id || (event.defaultPrevented && id !== "palette.toggle")) return;
  event.preventDefault();
  if (id === "palette.toggle") togglePalette();
  else runCommand(id);
}

registerCommand({ id: "mode.toggle", title: "Toggle edit / browse", keywords: ["mode", "edit", "browse", "links"], shortcut: "E", run: () => setMode(mode.peek() === "edit" ? "browse" : "edit") });
devices.forEach((each, index) =>
  registerCommand({
    id: `device.${each.id}`,
    title: each.width ? `${each.name} ${each.width}×${each.height}` : each.name,
    section: "Device",
    keywords: ["preset", "viewport", "size"],
    shortcut: String(index + 1),
    run: () => (device.value = each),
  }),
);
registerCommand({ id: "history.undo", title: "Undo", keywords: ["revert"], shortcut: "Mod+Z", run: undo });
registerCommand({ id: "diff.toggle", title: "Show / hide changes", keywords: ["diff", "git"], run: () => (showDiff.value = !showDiff.peek()) });
registerCommand({ id: "page.reload", title: "Reload page", keywords: ["refresh"], run: reloadPage });
registerCommand({ id: "selection.parent", title: "Select parent", keywords: ["up", "ancestor"], shortcut: "Esc", run: selectParent });
registerCommand({ id: "selection.clear", title: "Deselect", keywords: ["clear", "selection", "none"], run: () => select(null) });
registerAdopt({
  file: () => page.peek(),
  applied: () => {
    reloadPage();
    void refreshDiff();
  },
  say,
});
registerTheme({ document: () => frame?.contentDocument ?? null, file: () => page.peek(), say, reload: reloadPage, saved: () => void refreshDiff() });
registerCommand({ id: "help.show", title: "Keyboard shortcuts", keywords: ["help", "keys", "keymap"], shortcut: "?", run: () => togglePalette("help") });

effect(() => {
  for (const name of pages.value)
    registerCommand({ id: `page.open.${name}`, title: name, section: "Page", keywords: ["go", "open"], run: () => openPage(name) });
});

trackRequests();
connect({ say, changed: () => void refreshDiff() });
registerStructureCommands();
addEventListener("keydown", hotkey);
document.addEventListener("mouseover", (event) => (hint.value = (event.target as Node).nodeType === 1 ? describeControl(event.target as Element) : ""));
addEventListener("paste", handlePaste);
guardShellDrops(window);
connectHost({
  page,
  pages,
  editMode: () => mode.peek() === "edit",
  frame: () => frame,
  say,
  openPage,
  reloadPage,
  refreshPages,
  changed: () => void refreshDiff(),
});

render(<App />, document.getElementById("app")!);
await refreshPages();
void refreshDiff();
void loadTabs();
startPublishPolling();
