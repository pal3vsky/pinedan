import { signal } from "@preact/signals";
import { ImagePlus, Link, Link2 } from "lucide";
import { useState } from "preact/hooks";
import { host } from "../host.ts";
import { selected } from "../selection.ts";
import { Icon } from "../shell/icon.tsx";
import { changeEmbed, embedUrlOf, setAlt, setImageLink } from "./actions.ts";
import { embedOf, imageOf } from "./drop.ts";
import { mediaPanel, openMedia } from "./media.tsx";

export const layoutTick = signal(0);

export function bumpLayout() {
  layoutTick.value++;
}

type Box = { left: number; top: number; right: number; bottom: number };

export function inspectorPosition(frame: Box, scale: number, element: Box, size: { width: number; height: number }): { left: number; top: number } | null {
  const top = frame.top + element.top * scale;
  const bottom = frame.top + element.bottom * scale;
  if (bottom < frame.top || top > frame.bottom) return null;
  const below = bottom + 8;
  const y = below + size.height <= frame.bottom - 8 ? below : Math.max(frame.top + 8, top - size.height - 8);
  const left = frame.left + element.left * scale;
  const x = Math.max(frame.left + 8, Math.min(left, frame.right - size.width - 8));
  return { left: x, top: Math.min(y, frame.bottom - size.height - 8) };
}

function saveOnEnter(event: KeyboardEvent, save: () => void, reset: () => void) {
  if (event.key === "Enter") {
    event.preventDefault();
    save();
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    reset();
    (event.currentTarget as HTMLElement).blur();
  }
}

function ImageTools({ image }: { image: HTMLImageElement }) {
  const [alt, setAltText] = useState(image.getAttribute("alt") ?? "");
  const wrapped = image.parentElement?.tagName === "A" ? image.parentElement.getAttribute("href") ?? "" : "";
  const [href, setHref] = useState(wrapped);
  const [linking, setLinking] = useState(false);
  return (
    <>
      <div class="inline">
        <input
          class="field"
          placeholder="Describe this image for people who can't see it"
          aria-label="Image description"
          value={alt}
          onInput={(event) => setAltText(event.currentTarget.value)}
          onKeyDown={(event) => saveOnEnter(event, () => void setAlt(image, alt), () => setAltText(image.getAttribute("alt") ?? ""))}
          onBlur={() => void setAlt(image, alt)}
        />
        <button class={`icon ${linking || wrapped ? "on" : ""}`} title="Link" aria-label="Link" aria-pressed={linking} onClick={() => setLinking(!linking)}>
          <Icon node={Link} />
        </button>
        <button class="icon" title="Replace image" aria-label="Replace image" data-owner="media" onClick={() => openMedia({ mode: "replace", image })}>
          <Icon node={ImagePlus} />
        </button>
      </div>
      {linking && (
        <div class="inline">
          <input
            class="field"
            placeholder="Where should clicking the image go? (leave empty for no link)"
            aria-label="Image link"
            value={href}
            ref={(element) => {
              if (element && !element.dataset.focused) {
                element.dataset.focused = "1";
                element.focus();
              }
            }}
            onInput={(event) => setHref(event.currentTarget.value)}
            onKeyDown={(event) =>
              saveOnEnter(
                event,
                () => void setImageLink(image, href).then(() => setLinking(false)),
                () => setHref(wrapped),
              )
            }
          />
        </div>
      )}
    </>
  );
}

function EmbedTools({ element }: { element: HTMLElement }) {
  const original = embedUrlOf(element);
  const [url, setUrl] = useState(original);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await changeEmbed(element, url);
    setBusy(false);
  };
  return (
    <form
      class="inline"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <span class="field-icon">
        <Icon node={Link2} size={14} />
      </span>
      <input class="field" aria-label="Embed link" placeholder="Paste a new link" value={url} disabled={busy} onInput={(event) => setUrl(event.currentTarget.value)} onKeyDown={(event) => event.key === "Escape" && setUrl(original)} />
      <button class="button primary" disabled={busy || !url.trim() || url.trim() === original}>
        {busy ? "Changing…" : "Change"}
      </button>
    </form>
  );
}

export function Inspector() {
  layoutTick.value;
  const element = selected.value;
  const frame = host.frame();
  if (!element?.isConnected || !frame || mediaPanel.value || !host.editMode()) return null;
  const image = imageOf(element);
  const embed = image ? null : embedOf(element);
  if (!image && !embed) return null;
  const target = image?.closest('[data-block="image"]') ?? image ?? embed!;
  const box = frame.getBoundingClientRect();
  const scale = frame.offsetWidth ? box.width / frame.offsetWidth : 1;
  const width = 360;
  const position = inspectorPosition(box, scale, target.getBoundingClientRect(), { width, height: image ? 84 : 48 });
  if (!position) return null;
  const key = `${host.page.value}:${(image ?? embed)!.dataset.pd}`;
  return (
    <div class="inspector" role="group" aria-label={image ? "Image" : "Embed"} style={{ left: `${position.left}px`, top: `${position.top}px`, width: `${width}px` }}>
      {image ? <ImageTools key={key} image={image} /> : <EmbedTools key={key} element={embed!} />}
    </div>
  );
}
