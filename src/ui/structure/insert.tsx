import { useEffect, useRef, useState } from "preact/hooks";
import { CodeXml, Image, LayoutGrid, Minus, MoveVertical, Type, type IconNode } from "lucide";
import type { NodeType } from "../../core/blocks.ts";
import { fileOf } from "../api.ts";
import { Icon } from "../shell/icon.tsx";
import { GridPicker } from "../layout/picker.tsx";
import { insertAt } from "./actions.ts";
import { domTree, flowTypes, insertChoices, type Slot } from "./model.ts";
import { frameDocument, say } from "./ops.ts";
import { altFrom, relativeUrl, snippets } from "./snippets.ts";
import { menu, type Menu } from "./state.ts";

const icons: Partial<Record<NodeType, IconNode>> = { text: Type, image: Image, embed: CodeXml, grid: LayoutGrid, spacer: MoveVertical, divider: Minus };

const hints: Partial<Record<NodeType, string>> = { image: "Upload", embed: "Paste a link", grid: "Up to 3 × 3" };

function close() {
  menu.value = null;
}

async function upload(slot: Slot, file: File) {
  const document = frameDocument.peek();
  if (!document) return;
  const page = fileOf(document.location);
  const form = new FormData();
  form.set("file", file);
  form.set("page", page);
  say("Uploading…");
  const response = await fetch("/__pinedan/api/upload", { method: "POST", body: form });
  const body = await response.json().catch(() => ({ error: response.statusText }));
  if (!response.ok) return say(body.error, true);
  await insertAt(slot, snippets.image(relativeUrl(page, body.path), altFrom(file.name)), "image");
}

async function embed(slot: Slot, url: string) {
  const response = await fetch("/__pinedan/api/embed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
  const body = await response.json().catch(() => ({ error: response.statusText }));
  if (!response.ok) return say(body.error, true);
  close();
  await insertAt(slot, body.html, "embed");
}

function EmbedForm({ slot }: { slot: Slot }) {
  const [url, setUrl] = useState("");
  return (
    <form
      class="insert-embed"
      onSubmit={(event) => {
        event.preventDefault();
        if (url.trim()) void embed(slot, url.trim());
      }}
    >
      <input placeholder="Paste a YouTube, Vimeo, SoundCloud or web link" aria-label="Link" value={url} ref={(element) => element?.focus()} onInput={(event) => setUrl(event.currentTarget.value)} />
    </form>
  );
}

function choose(current: Menu, type: NodeType, file: HTMLInputElement | null) {
  if (type === "grid" || type === "embed") menu.value = { ...current, view: type };
  else if (type === "image") file?.click();
  else {
    close();
    void insertAt(current.slot, type === "text" ? snippets.text() : type === "spacer" ? snippets.spacer() : snippets.divider(), type);
  }
}

export function InsertMenu() {
  const current = menu.value;
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!current) return;
    const away = (event: MouseEvent) => !box.current?.contains(event.target as Node) && close();
    const key = (event: KeyboardEvent) => event.key === "Escape" && close();
    addEventListener("mousedown", away, true);
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("mousedown", away, true);
      removeEventListener("keydown", key, true);
    };
  }, [current]);
  const document = frameDocument.value;
  if (!current || !document) return null;
  const choices = insertChoices(domTree(document), current.slot, flowTypes);
  const left = Math.max(8, Math.min(current.x - 110, innerWidth - 236));
  const top = Math.max(8, Math.min(current.y + 14, innerHeight - 300));
  return (
    <div class={`insert-menu ${current.view === "grid" ? "resize" : current.view === "embed" ? "wide" : ""}`} ref={box} style={{ left: `${left}px`, top: `${top}px` }} role="menu" aria-label="Insert">
      {current.view === "grid" ? (
        <GridPicker
          onPick={(size) => {
            close();
            void insertAt(current.slot, snippets.grid(size), "grid");
          }}
        />
      ) : current.view === "embed" ? (
        <EmbedForm slot={current.slot} />
      ) : (
        choices.map((choice) => (
          <button
            role="menuitem"
            class="insert-item"
            data-type={choice.type}
            disabled={!!choice.problem}
            title={choice.problem ?? `Insert ${choice.label.toLowerCase()}`}
            onClick={() => choose(current, choice.type, file.current)}
          >
            <Icon node={icons[choice.type]!} />
            <span class="insert-label">{choice.label}</span>
            <span class="insert-hint">{choice.problem ? "not here" : hints[choice.type] ?? ""}</span>
          </button>
        ))
      )}
      <input
        ref={file}
        type="file"
        accept="image/*,.heic,.heif"
        hidden
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0];
          close();
          if (picked) void upload(current.slot, picked);
        }}
      />
    </div>
  );
}
