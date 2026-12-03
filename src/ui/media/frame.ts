import { host } from "../host.ts";
import { isTyping } from "../keymap.ts";
import { select } from "../selection.ts";
import { paletteMode } from "../shell/palette.tsx";
import { currentPlace, insertImages, insertLink, replaceWithUpload } from "./actions.ts";
import { bumpLayout } from "./inspector.tsx";
import { dropTarget, embedOf, imageOf, looksLikeUrl, placeFor, type DropTarget } from "./drop.ts";

const style = `
html:not([data-pd-browse]) iframe{pointer-events:none}
[data-pd-drop]{outline:2px dashed #16a34a!important;outline-offset:2px}
[data-pd-drop=before]{outline:0!important;box-shadow:0 -3px 0 #16a34a!important}
[data-pd-drop=after]{outline:0!important;box-shadow:0 3px 0 #16a34a!important}
`;

function hasFiles(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes("Files");
}

function marked(target: DropTarget | null): [Element, string] | null {
  if (!target) return null;
  return target.kind === "replace" ? [target.image, "replace"] : [target.place.target, target.place.position];
}

export function attachMedia(document: Document): () => void {
  const sheet = document.createElement("style");
  sheet.setAttribute("data-pinedan", "");
  sheet.textContent = style;
  document.head.append(sheet);
  let shown: Element | null = null;

  const show = (target: DropTarget | null) => {
    const mark = marked(target);
    if (shown && shown !== mark?.[0]) shown.removeAttribute("data-pd-drop");
    shown = mark?.[0] ?? null;
    if (mark) mark[0].setAttribute("data-pd-drop", mark[1]);
  };

  const listeners: [string, (event: any) => void][] = [
    [
      "dragover",
      (event: DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        if (!host.editMode()) {
          event.dataTransfer!.dropEffect = "none";
          return;
        }
        event.dataTransfer!.dropEffect = "copy";
        show(dropTarget(event.target as Element, event.clientY));
      },
    ],
    ["dragleave", (event: DragEvent) => !event.relatedTarget && show(null)],
    [
      "drop",
      (event: DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        show(null);
        if (!host.editMode()) return host.say("Switch to Edit to add images.");
        const files = [...(event.dataTransfer?.files ?? [])];
        const target = dropTarget(event.target as Element, event.clientY);
        if (target?.kind === "replace" && files.length === 1) void replaceWithUpload(target.image, files[0]!);
        else void insertImages(files, target?.kind === "insert" ? target.place : target ? placeFor(target.image) : currentPlace().place);
      },
    ],
    ["paste", (event: ClipboardEvent) => handlePaste(event)],
  ];
  for (const [type, listener] of listeners) document.addEventListener(type, listener, true);
  const view = document.defaultView;
  const pick = (event: MouseEvent) => {
    if (!host.editMode()) return;
    const target = event.target as Element;
    const embed = embedOf(target);
    const picked = imageOf(target) ?? (embed?.querySelector("iframe") || embed?.tagName === "IFRAME" ? embed : null);
    if (!picked?.hasAttribute("data-pd")) return;
    event.preventDefault();
    event.stopPropagation();
    select(picked);
  };
  view?.addEventListener("click", pick, true);
  view?.addEventListener("scroll", bumpLayout);
  view?.addEventListener("resize", bumpLayout);
  return () => {
    for (const [type, listener] of listeners) document.removeEventListener(type, listener, true);
    view?.removeEventListener("click", pick, true);
    view?.removeEventListener("scroll", bumpLayout);
    view?.removeEventListener("resize", bumpLayout);
    sheet.remove();
  };
}

export function setBrowsing(document: Document | null, browsing: boolean) {
  document?.documentElement.toggleAttribute("data-pd-browse", browsing);
}

export function handlePaste(event: ClipboardEvent) {
  if (!host.editMode() || isTyping(event.target) || paletteMode.peek()) return;
  const data = event.clipboardData;
  if (!data) return;
  const files = [...data.files].filter((file) => file.type.startsWith("image/"));
  const text = data.getData("text/plain");
  if (!files.length && !looksLikeUrl(text)) return;
  event.preventDefault();
  const { place, fallback } = currentPlace();
  if (files.length) void insertImages(files, place, fallback);
  else void insertLink(text, place, fallback);
}

export function guardShellDrops(window: Window) {
  for (const type of ["dragover", "drop"])
    window.addEventListener(type, (event) => {
      if (hasFiles(event as DragEvent)) event.preventDefault();
    });
}
