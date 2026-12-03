import { createRef } from "preact";
import { signal } from "@preact/signals";
import { ImagePlus, Link, Upload } from "lucide";
import { useRef } from "preact/hooks";
import { registerCommand } from "../commands.ts";
import { host } from "../host.ts";
import { Popover, anchorOf } from "../popover.tsx";
import { selected } from "../selection.ts";
import { Icon } from "../shell/icon.tsx";
import { currentPlace, insertExistingImage, insertImages, insertLink, listMedia, replaceImage, replaceWithUpload, uploads, type MediaEntry } from "./actions.ts";
import { imageOf } from "./drop.ts";

type Panel = { mode: "insert"; focus: "link" | "library" } | { mode: "replace"; image: HTMLImageElement };

export const mediaPanel = signal<Panel | null>(null);
const library = signal<MediaEntry[] | null>(null);
const filter = signal("");
const link = signal("");
const working = signal(false);

const button = createRef<HTMLButtonElement>();

export function openMedia(next: Panel) {
  mediaPanel.value = next;
  filter.value = "";
  link.value = "";
  library.value = null;
  void listMedia()
    .then((entries) => (library.value = entries))
    .catch(() => (library.value = []));
}

export function filterMedia(entries: MediaEntry[], query: string): MediaEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = entries.filter((entry) => words.every((word) => entry.path.toLowerCase().includes(word) || (word === "unused" && !entry.pages.length)));
  return matching.sort((a, b) => Number(!!a.pages.length) - Number(!!b.pages.length) || a.path.localeCompare(b.path));
}

export function placeHint(place: { fallback: boolean; position?: string }): string {
  if (place.fallback) return "Goes at the end of the page. Click a spot on the page first to choose where.";
  return place.position === "append" ? "Goes at the end of the selected section." : "Goes right after the selected block.";
}

async function busy(work: () => Promise<unknown>) {
  working.value = true;
  try {
    await work();
  } finally {
    working.value = false;
  }
}

function close() {
  mediaPanel.value = null;
}

function choose(entry: MediaEntry) {
  const panel = mediaPanel.peek();
  if (!panel) return;
  close();
  if (panel.mode === "replace") void replaceImage(panel.image, entry.path);
  else {
    const { place, fallback } = currentPlace();
    void insertExistingImage(entry.path, place, fallback);
  }
}

function uploadChosen(files: File[]) {
  const panel = mediaPanel.peek();
  if (!panel || !files.length) return;
  close();
  if (panel.mode === "replace") void replaceWithUpload(panel.image, files[0]!);
  else {
    const { place, fallback } = currentPlace();
    void insertImages(files, place, fallback);
  }
}

function addLink() {
  const url = link.peek().trim();
  if (!url) return;
  const { place, fallback } = currentPlace();
  void busy(async () => {
    if (await insertLink(url, place, fallback)) close();
  });
}

function Library() {
  const entries = library.value;
  if (entries === null) return <p class="muted pad">Loading your images…</p>;
  const shown = filterMedia(entries, filter.value);
  return (
    <>
      <input class="field" placeholder="Filter images (try “unused”)" aria-label="Filter images" value={filter.value} onInput={(event) => (filter.value = event.currentTarget.value)} />
      {shown.length ? (
        <ul class="thumbs">
          {shown.map((entry) => (
            <li>
              <button class="thumb" title={entry.pages.length ? `${entry.path}\nUsed on ${entry.pages.join(", ")}` : `${entry.path}\nNot used on any page`} onClick={() => choose(entry)}>
                <img src={`/${entry.path}`} alt="" loading="lazy" />
                {!entry.pages.length && <span class="unused">unused</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class="muted pad">{entries.length ? "No images match." : "No images on the site yet."}</p>
      )}
    </>
  );
}

function MediaPanel() {
  const panel = mediaPanel.value!;
  const file = useRef<HTMLInputElement>(null);
  const anchor = anchorOf(button.current);
  const replacing = panel.mode === "replace";
  const place = currentPlace();
  if (!anchor) return null;
  return (
    <Popover anchor={anchor} align="right" width={380} label={replacing ? "Replace image" : "Add to the page"} owner="media" onClose={close}>
      <div class="sheet-head">
        <span>{replacing ? "Replace image" : "Add to the page"}</span>
      </div>
      <div class="sheet-body">
        {!replacing && (
          <>
            <form
              class="inline"
              onSubmit={(event) => {
                event.preventDefault();
                addLink();
              }}
            >
              <span class="field-icon">
                <Icon node={Link} size={14} />
              </span>
              <input
                class="field"
                placeholder="Paste a video or website link"
                aria-label="Link to embed"
                value={link.value}
                disabled={working.value}
                ref={(element) => {
                  if (panel.focus === "link" && element && !element.dataset.focused) {
                    element.dataset.focused = "1";
                    element.focus();
                  }
                }}
                onInput={(event) => (link.value = event.currentTarget.value)}
              />
              <button class="button primary" disabled={working.value || !link.value.trim()}>
                {working.value ? "Adding…" : "Add"}
              </button>
            </form>
            <p class="hint">{placeHint({ fallback: place.fallback, position: place.place?.position })}</p>
          </>
        )}
        <div class="inline">
          <button class="button" onClick={() => file.current?.click()}>
            <Icon node={Upload} size={14} /> Upload from computer
          </button>
          <span class="muted">or drop image files onto the page</span>
          <input
            ref={file}
            type="file"
            accept="image/*"
            multiple={!replacing}
            hidden
            aria-label="Choose image files"
            onChange={(event) => uploadChosen([...(event.currentTarget.files ?? [])])}
          />
        </div>
        <div class="label">Your images</div>
        <Library />
      </div>
    </Popover>
  );
}

function UploadProgress() {
  const list = uploads.value;
  if (!list.length) return null;
  return (
    <div class="uploads" role="status">
      {list.map((upload) => (
        <div class="upload">
          <span>Uploading {upload.name}</span>
          <span class="bar-track">
            <span class="bar-fill" style={{ width: `${Math.round(upload.progress * 100)}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function MediaButton() {
  return (
    <button
      class={`icon ${mediaPanel.value ? "on" : ""}`}
      title="Add image, video or link"
      aria-label="Add image, video or link"
      aria-expanded={!!mediaPanel.value}
      data-owner="media"
      ref={button}
      onClick={() => (mediaPanel.value ? close() : openMedia({ mode: "insert", focus: "library" }))}
    >
      <Icon node={ImagePlus} />
    </button>
  );
}

export function MediaLayer() {
  return (
    <>
      {mediaPanel.value && <MediaPanel />}
      <UploadProgress />
    </>
  );
}

function selectedImage(): HTMLImageElement | null {
  const element = selected.peek();
  return element?.isConnected ? imageOf(element) : null;
}

registerCommand({
  id: "media.insert",
  title: "Insert image…",
  section: "Media",
  keywords: ["picture", "photo", "add", "library"],
  run: () => openMedia({ mode: "insert", focus: "library" }),
});
registerCommand({
  id: "media.embed",
  title: "Embed link…",
  section: "Media",
  keywords: ["video", "youtube", "vimeo", "soundcloud", "bandcamp", "website", "url"],
  run: () => openMedia({ mode: "insert", focus: "link" }),
});
registerCommand({
  id: "media.replace",
  title: "Replace image…",
  section: "Media",
  keywords: ["swap", "change", "picture", "photo"],
  run: () => {
    const image = selectedImage();
    if (image) openMedia({ mode: "replace", image });
    else host.say("Select an image first.");
  },
});
