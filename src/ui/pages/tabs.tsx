import { createRef } from "preact";
import { signal } from "@preact/signals";
import { useRef, useState } from "preact/hooks";
import { FilePlus, FileText, GripVertical, PanelsTopLeft, Pencil, Plus, Trash2 } from "lucide";
import { send } from "../api.ts";
import { registerCommand, unregisterCommand } from "../commands.ts";
import { host } from "../host.ts";
import { Popover, anchorOf } from "../popover.tsx";
import { Icon } from "../shell/icon.tsx";
import { folderOf, moveItem, newPageHtml, pageFileFor, pageFileName, stripAnnotations, type Inbound, type Tab, type Tabs } from "./pages.ts";

type TabsOp =
  | { op: "add"; label: string; href: string; template: string }
  | { op: "rename"; href: string; label: string }
  | { op: "reorder"; hrefs: string[] }
  | { op: "remove"; href: string; deleteFile?: boolean }
  | { op: "renamePage"; from: string; to: string }
  | { op: "page"; path: string; template: string; base: string }
  | { op: "deletePage"; path: string };

type Editing = { href: string; field: "label" | "file" } | { href: null; field: "new" | "page" };

type Removing = { tab: Tab; page: boolean; inbound: Inbound[] | null; deleteFile: boolean };

export const tabsOpen = signal(false);
export const tabs = signal<Tabs | null>(null);
const editing = signal<Editing | null>(null);
const removing = signal<Removing | null>(null);
const busy = signal(false);
const dragging = signal<number | null>(null);
const dropAt = signal<number | null>(null);

const button = createRef<HTMLButtonElement>();
let goCommands: string[] = [];

export async function loadTabs() {
  tabs.value = await send<Tabs>("tabs").catch(() => null);
  for (const id of goCommands) unregisterCommand(id);
  goCommands = (tabs.value?.tabs ?? []).map((tab, index) => {
    const id = `tabs.go.${index + 1}`;
    registerCommand({ id, title: `Go to tab ${index + 1}: ${tab.label}`, section: "Tab", keywords: ["page", "open", tab.href], run: () => host.openPage(tab.href) });
    return id;
  });
}

function post(op: TabsOp, dryRun = false) {
  return send<{ changed: string[]; deleted: string[]; inbound: Inbound[] }>("tabs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(dryRun ? { ...op, dryRun } : op),
  });
}

async function sourceOf(page: string | null): Promise<string | null> {
  return page ? stripAnnotations(await (await fetch(`/${page}`)).text()) : null;
}

export function defaultPagePath(title: string): string {
  return pageFileFor(title, host.pages.peek(), folderOf(host.page.peek()));
}

async function addPage(title: string, path: string) {
  const name = title.trim();
  if (!name) return host.say("Give the page a title first.", true);
  const file = pageFileName(path.trim() || defaultPagePath(name));
  const base = host.page.peek();
  const template = newPageHtml(await sourceOf(host.pages.peek().includes(base) ? base : null), name);
  await run({ op: "page", path: file, template, base }, `Created ${file}`, file);
}

async function run(op: TabsOp, done: string, next?: string) {
  busy.value = true;
  try {
    await post(op);
    editing.value = null;
    removing.value = null;
    await Promise.all([loadTabs(), host.refreshPages()]);
    if (next && next !== host.page.peek()) host.openPage(next);
    else host.reloadPage();
    host.changed();
    host.say(done);
    return true;
  } catch (error) {
    host.say((error as Error).message, true);
    return false;
  } finally {
    busy.value = false;
  }
}

async function addTab(label: string) {
  const name = label.trim();
  if (!name) return (editing.value = null);
  const list = tabs.peek()?.tabs ?? [];
  const reference = list.find((tab) => !tab.href.includes("/"))?.href ?? (host.pages.peek().includes("index.html") ? "index.html" : null);
  const source = await sourceOf(reference);
  const href = pageFileFor(name, host.pages.peek());
  await run({ op: "add", label: name, href, template: newPageHtml(source, name) }, `Added the “${name}” tab`, href);
}

function renameTab(tab: Tab, label: string) {
  const name = label.trim();
  if (!name || name === tab.label) return (editing.value = null);
  return run({ op: "rename", href: tab.href, label: name }, `Renamed the tab to “${name}”`);
}

export function renameFile(from: string, input: string) {
  const to = pageFileName(input);
  if (!input.trim() || to === from) return (editing.value = null);
  return run({ op: "renamePage", from, to }, `Renamed the page file to ${to}`, host.page.peek() === from ? to : undefined);
}

function reorder(from: number, to: number) {
  const list = tabs.peek()?.tabs ?? [];
  const next = moveItem(list, from, to);
  if (next.every((tab, index) => tab.href === list[index]!.href)) return;
  void run({ op: "reorder", hrefs: next.map((tab) => tab.href) }, "Moved the tab");
}

async function startRemove(tab: Tab, page = false) {
  removing.value = { tab, page, inbound: null, deleteFile: page };
  try {
    const { inbound } = await post(page ? { op: "deletePage", path: tab.href } : { op: "remove", href: tab.href }, true);
    if (removing.peek()?.tab === tab) removing.value = { ...removing.peek()!, inbound };
  } catch (error) {
    removing.value = null;
    host.say((error as Error).message, true);
  }
}

function confirmRemove() {
  const state = removing.peek();
  if (!state) return;
  const rest = (tabs.peek()?.tabs ?? []).filter((tab) => tab.href !== state.tab.href);
  const away = state.deleteFile && host.page.peek() === state.tab.href ? (rest[0]?.href ?? host.pages.peek().find((page) => page !== state.tab.href)) : undefined;
  if (state.page) void run({ op: "deletePage", path: state.tab.href }, `Deleted ${state.tab.href}`, away);
  else void run({ op: "remove", href: state.tab.href, deleteFile: state.deleteFile }, `Removed the “${state.tab.label}” tab`, away);
}

export async function openTabs(next: Editing | null = null) {
  tabsOpen.value = true;
  removing.value = null;
  editing.value = next;
  await loadTabs();
}

function currentTab(): Tab | undefined {
  return tabs.peek()?.tabs.find((tab) => tab.href === host.page.peek());
}

function NameInput({ value, placeholder, label, onDone }: { value: string; placeholder: string; label: string; onDone: (value: string | null) => unknown }) {
  const settled = useRef(false);
  const finish = (result: string | null) => {
    if (settled.current) return;
    settled.current = true;
    void Promise.resolve(onDone(result)).finally(() => (settled.current = false));
  };
  return (
    <input
      class="field"
      value={value}
      placeholder={placeholder}
      aria-label={label}
      data-own-escape
      disabled={busy.value}
      ref={(element) => {
        if (element && document.activeElement !== element) {
          element.focus();
          element.select();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(event.currentTarget.value);
        else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}

function Row({ tab, index }: { tab: Tab; index: number }) {
  const edit = editing.value;
  const current = tab.href === host.page.value;
  const marker = dropAt.value === index ? "drop-before" : dropAt.value === index + 1 && index === (tabs.value?.tabs.length ?? 0) - 1 ? "drop-after" : "";
  if (edit?.href === tab.href) {
    const file = edit.field === "file";
    return (
      <li class="tab-row editing">
        <NameInput
          value={file ? tab.href : tab.label}
          label={file ? "Page file name" : "Tab name"}
          placeholder={file ? "page-name.html" : "Tab name"}
          onDone={(value) => (value === null ? (editing.value = null) : file ? renameFile(tab.href, value) : renameTab(tab, value))}
        />
      </li>
    );
  }
  return (
    <li
      class={`tab-row ${current ? "current" : ""} ${marker}`}
      draggable={!busy.value}
      data-href={tab.href}
      onDragStart={(event) => {
        dragging.value = index;
        event.dataTransfer?.setData("text/x-pinedan-tab", tab.href);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        if (dragging.value === null) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        dropAt.value = event.clientY < box.top + box.height / 2 ? index : index + 1;
      }}
      onDrop={(event) => {
        event.preventDefault();
        const from = dragging.value;
        const to = dropAt.value;
        dragging.value = dropAt.value = null;
        if (from !== null && to !== null) reorder(from, to);
      }}
      onDragEnd={() => (dragging.value = dropAt.value = null)}
    >
      <span class="grip" title="Drag to reorder">
        <Icon node={GripVertical} size={14} />
      </span>
      <button class="tab-open" title={`Open ${tab.href}`} onClick={() => host.openPage(tab.href)} onDblClick={() => (editing.value = { href: tab.href, field: "label" })}>
        <span class="tab-label">{tab.label}</span>
        <span class="tab-file">{tab.href}</span>
      </button>
      <span class="row-actions">
        <button class="mini" title="Rename tab" aria-label={`Rename ${tab.label}`} onClick={() => (editing.value = { href: tab.href, field: "label" })}>
          <Icon node={Pencil} size={14} />
        </button>
        <button class="mini" title="Rename page file" aria-label={`Rename file ${tab.href}`} onClick={() => (editing.value = { href: tab.href, field: "file" })}>
          <Icon node={FileText} size={14} />
        </button>
        <button class="mini" title="Remove tab" aria-label={`Remove ${tab.label}`} onClick={() => void startRemove(tab)}>
          <Icon node={Trash2} size={14} />
        </button>
      </span>
    </li>
  );
}

function RemoveConfirm({ state }: { state: Removing }) {
  const { tab, page, inbound, deleteFile } = state;
  return (
    <div class="sheet-body">
      <p class="lead">{page ? `Delete the page ${tab.href}?` : `Remove “${tab.label}” from the tabs?`}</p>
      <p class="muted">{page ? "Undo brings it back if you change your mind." : "The page itself stays on the site unless you also delete it."}</p>
      {inbound === null ? (
        <p class="muted">Looking for links to this page…</p>
      ) : inbound.length ? (
        <>
          <p>Other pages still link to it:</p>
          <ul class="links">
            {inbound.map((link) => (
              <li>
                <strong>{link.page}</strong> <span class="muted">{link.href}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p class="muted">No other pages link to it.</p>
      )}
      {page ? (
        inbound?.length ? <p>Those links will stop working.</p> : null
      ) : (
        <label class="check">
          <input type="checkbox" checked={deleteFile} onChange={(event) => (removing.value = { ...state, deleteFile: event.currentTarget.checked })} />
          Also delete the page file ({tab.href}){deleteFile && inbound?.length ? ". Those links will stop working." : ""}
        </label>
      )}
      <div class="actions">
        <button class="button" onClick={() => (removing.value = null)}>
          Cancel
        </button>
        <button class="button danger" disabled={busy.value || inbound === null} onClick={confirmRemove}>
          {page ? "Delete page" : "Remove tab"}
        </button>
      </div>
    </div>
  );
}

function NewPageForm() {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState<string | null>(null);
  const file = path ?? (title.trim() ? defaultPagePath(title) : "");
  const submit = (event: Event) => {
    event.preventDefault();
    void addPage(title, file);
  };
  return (
    <form class="sheet-body new-page" onSubmit={submit}>
      <p class="muted">A page that isn't in the tab menu. Link to it from any page.</p>
      <input
        class="field"
        placeholder="Page title"
        aria-label="Page title"
        value={title}
        disabled={busy.value}
        ref={(element) => {
          if (element && !element.dataset.focused) {
            element.dataset.focused = "1";
            element.focus();
          }
        }}
        onInput={(event) => setTitle(event.currentTarget.value)}
      />
      <label class="stacked">
        <span class="muted">File</span>
        <input class="field" placeholder="folder/page-name.html" aria-label="Page file" value={file} disabled={busy.value} onInput={(event) => setPath(event.currentTarget.value)} />
      </label>
      <div class="actions">
        <button type="button" class="button" onClick={() => (editing.value = null)}>
          Cancel
        </button>
        <button class="button primary" disabled={busy.value || !title.trim()}>
          Create page
        </button>
      </div>
    </form>
  );
}

function TabsPanel() {
  const data = tabs.value;
  const close = () => {
    tabsOpen.value = false;
    editing.value = null;
    removing.value = null;
  };
  const anchor = anchorOf(button.current);
  if (!anchor) return null;
  return (
    <Popover anchor={anchor} label="Tabs" owner="tabs" width={340} onClose={close}>
      {editing.value?.field === "page" || removing.value?.page ? (
        <div class="sheet-head">
          <span>Pages</span>
        </div>
      ) : (
        <div class="sheet-head">
          <span>Tabs</span>
          <span class="muted">the menu on every page</span>
        </div>
      )}
      {removing.value ? (
        <RemoveConfirm state={removing.value} />
      ) : editing.value?.field === "page" ? (
        <NewPageForm />
      ) : (
        <>
          {data === null ? (
            <p class="muted pad">Loading…</p>
          ) : data.tabs.length === 0 ? (
            <p class="muted pad">This site has no tab menu yet.</p>
          ) : (
            <ul class="tab-list" onDragLeave={(event) => event.currentTarget === event.target && (dropAt.value = null)}>
              {data.tabs.map((tab, index) => (
                <Row tab={tab} index={index} />
              ))}
            </ul>
          )}
          {editing.value?.field === "new" ? (
            <div class="tab-row editing">
              <NameInput value="" label="New tab name" placeholder="Name of the new tab" onDone={(value) => (value === null ? (editing.value = null) : void addTab(value))} />
            </div>
          ) : (
            <div class="add-rows">
              <button class="add-row" disabled={busy.value} onClick={() => (editing.value = { href: null, field: "new" })}>
                <Icon node={Plus} size={14} /> Add tab
              </button>
              <button class="add-row" disabled={busy.value} onClick={() => (editing.value = { href: null, field: "page" })}>
                <Icon node={FilePlus} size={14} /> New page
              </button>
            </div>
          )}
        </>
      )}
    </Popover>
  );
}

export function TabsButton() {
  return (
    <>
      <button
        class={`icon ${tabsOpen.value ? "on" : ""}`}
        title="Tabs"
        aria-label="Tabs"
        aria-expanded={tabsOpen.value}
        data-owner="tabs"
        ref={button}
        onClick={() => (tabsOpen.value ? (tabsOpen.value = false) : void openTabs())}
      >
        <Icon node={PanelsTopLeft} />
      </button>
      {tabsOpen.value && <TabsPanel />}
    </>
  );
}

registerCommand({ id: "tabs.show", title: "Show tabs", section: "Tab", keywords: ["pages", "menu", "nav", "reorder"], run: () => openTabs() });
registerCommand({ id: "tabs.add", title: "New tab…", section: "Tab", keywords: ["add", "create", "menu", "page"], run: () => openTabs({ href: null, field: "new" }) });
registerCommand({ id: "pages.add", title: "New page…", section: "Page", keywords: ["add", "create", "file", "not in menu"], run: () => openTabs({ href: null, field: "page" }) });
registerCommand({
  id: "pages.delete",
  title: "Delete page…",
  section: "Page",
  keywords: ["remove", "file"],
  run: async () => {
    await openTabs();
    const page = host.page.peek();
    if (currentTab()) return host.say("This page is a tab. Use Remove tab instead.");
    void startRemove({ href: page, label: page }, true);
  },
});
registerCommand({
  id: "tabs.rename",
  title: "Rename tab",
  section: "Tab",
  keywords: ["label", "title"],
  run: async () => {
    await openTabs();
    const tab = currentTab();
    if (tab) editing.value = { href: tab.href, field: "label" };
    else host.say("This page isn't one of the tabs. Pick a tab to rename.");
  },
});
registerCommand({
  id: "tabs.file",
  title: "Rename page file",
  section: "Tab",
  keywords: ["filename", "url", "address", "move"],
  run: async () => {
    await openTabs();
    const tab = currentTab();
    if (tab) editing.value = { href: tab.href, field: "file" };
    else host.say("This page isn't one of the tabs. Pick a tab to rename its file.");
  },
});
registerCommand({
  id: "tabs.remove",
  title: "Remove tab",
  section: "Tab",
  keywords: ["delete", "page"],
  run: async () => {
    await openTabs();
    const tab = currentTab();
    if (tab) void startRemove(tab);
  },
});
