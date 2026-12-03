import { anchor } from "./commands.ts";
import { attachDrag, frameDnd } from "./drag.ts";
import { attachPick, contextMenu, stopPick } from "./pick.ts";
import { actionTarget, isKitPage } from "./model.ts";
import { frameDocument, restoreSelection } from "./ops.ts";
import { hovered, menu, picker, relayout } from "./state.ts";

const pickStyle = `[data-pd-picking],[data-pd-picking] *{cursor:copy!important}`;

const style = `
[data-inner]:not(:has([data-pd])),[data-block="cell"]:not(:has([data-pd])){min-height:64px;outline:1px dashed #cbd5e1;outline-offset:-1px}
[data-block] img,[data-block] a:not([draggable=true]){-webkit-user-drag:none}
`;

let detach: (() => void) | null = null;
let observer: ResizeObserver | null = null;

function startDrag(document: Document) {
  const dnd = frameDnd(document);
  if (dnd) detach = attachDrag(document, dnd);
}

export function attachStructure(document: Document) {
  detach?.();
  detach = null;
  observer?.disconnect();
  frameDocument.value = document;
  hovered.value = null;
  menu.value = null;
  picker.value = null;
  stopPick();
  contextMenu.value = null;
  restoreSelection(document);
  relayout();
  const window = document.defaultView!;
  document.addEventListener("mouseover", (event) => {
    const next = actionTarget(event.target as Element);
    if (next !== hovered.peek()) hovered.value = next;
  });
  document.addEventListener("scroll", relayout, true);
  window.addEventListener("resize", relayout);
  observer = new window.ResizeObserver(relayout);
  observer.observe(document.documentElement);
  if (document.body) observer.observe(document.body);
  document.addEventListener("input", relayout);
  attachPick(document, (x, y) => anchor(document, x, y));
  const sheet = document.createElement("style");
  sheet.setAttribute("data-pinedan", "");
  sheet.textContent = isKitPage(document) ? pickStyle + style : pickStyle;
  document.head.append(sheet);
  if (!isKitPage(document)) return;
  const script = document.createElement("script");
  script.type = "module";
  script.src = "/__pinedan/frame.js";
  script.onload = () => startDrag(document);
  document.head.append(script);
}
