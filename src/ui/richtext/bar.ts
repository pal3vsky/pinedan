import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListOrdered,
  Pilcrow,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Underline,
  createElement,
  type IconNode,
} from "lucide";
import type { Heading, RichText, RichTextState } from "./richtext.ts";

export type FormatBar = { element: HTMLElement; update(): void; remove(): void };

type Button = { name: string; title: string; icon: (state: RichTextState) => IconNode; active: (state: RichTextState) => boolean; run(): void; blocksOnly?: boolean };

const style = `
.pd-format-bar{position:fixed;z-index:2147483000;display:flex;gap:2px;padding:4px;background:#111827;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.25);font:13px system-ui,sans-serif}
.pd-format-bar button{display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:none;color:#e5e7eb;cursor:pointer}
.pd-format-bar button:hover{background:#374151}
.pd-format-bar button[aria-pressed=true]{background:#3b82f6;color:#fff}
.pd-format-bar svg{width:16px;height:16px}
.pd-format-bar input{width:220px;padding:0 8px;border:0;border-radius:6px;background:#1f2937;color:#fff;font:inherit;outline:none}
.pd-format-bar input[hidden]{display:none}
`;

const headingCycle: Heading[] = ["paragraph", 1, 2, 3];
const headingIcons: Record<string, IconNode> = { paragraph: Pilcrow, 1: Heading1, 2: Heading2, 3: Heading3 };

function buttonsFor(handle: RichText, openLink: () => void): Button[] {
  return [
    { name: "bold", title: "Bold (Cmd+B)", icon: () => Bold, active: (state) => state.bold, run: handle.bold },
    { name: "italic", title: "Italic (Cmd+I)", icon: () => Italic, active: (state) => state.italic, run: handle.italic },
    { name: "underline", title: "Underline (Cmd+U)", icon: () => Underline, active: (state) => state.underline, run: handle.underline },
    { name: "link", title: "Link", icon: () => Link, active: (state) => state.link !== null, run: openLink },
    { name: "align-left", title: "Align left", icon: () => TextAlignStart, active: (state) => state.align === "left", run: () => handle.align("left"), blocksOnly: true },
    { name: "align-center", title: "Align center", icon: () => TextAlignCenter, active: (state) => state.align === "center", run: () => handle.align("center"), blocksOnly: true },
    { name: "align-right", title: "Align right", icon: () => TextAlignEnd, active: (state) => state.align === "right", run: () => handle.align("right"), blocksOnly: true },
    {
      name: "heading",
      title: "Paragraph / heading",
      icon: (state) => headingIcons[state.heading ?? "paragraph"]!,
      active: (state) => typeof state.heading === "number",
      run: () => handle.heading(headingCycle[(headingCycle.indexOf(handle.state().heading ?? "paragraph") + 1) % headingCycle.length]!),
      blocksOnly: true,
    },
    { name: "bullet-list", title: "Bulleted list", icon: () => List, active: (state) => state.bulletList, run: handle.bulletList, blocksOnly: true },
    { name: "ordered-list", title: "Numbered list", icon: () => ListOrdered, active: (state) => state.orderedList, run: handle.orderedList, blocksOnly: true },
  ];
}

export function showFormatBar(handle: RichText, frame: HTMLIFrameElement): FormatBar {
  const document = frame.ownerDocument;
  if (!document.querySelector("style[data-pd-format-bar]")) {
    const sheet = document.createElement("style");
    sheet.setAttribute("data-pd-format-bar", "");
    sheet.textContent = style;
    document.head.append(sheet);
  }
  const bar = document.createElement("div");
  bar.className = "pd-format-bar";
  bar.setAttribute("role", "toolbar");
  const input = document.createElement("input");
  input.type = "url";
  input.placeholder = "https://… (empty removes)";
  input.hidden = true;

  let applied = false;
  const closeLink = () => {
    input.hidden = true;
    handle.hold(false);
  };
  const openLink = () => {
    input.value = handle.state().link ?? "";
    input.hidden = false;
    handle.hold(true);
    applied = false;
    input.focus();
    input.select();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    applied = true;
    closeLink();
    if (event.key === "Enter") handle.link(input.value.trim() || null);
    else handle.focus();
  });
  input.addEventListener("blur", () => {
    if (applied || input.hidden) return;
    closeLink();
    handle.commit();
  });

  const buttons = buttonsFor(handle, openLink).filter((button) => !button.blocksOnly || handle.state().blocks);
  const elements = buttons.map((button) => {
    const element = document.createElement("button");
    element.type = "button";
    element.title = button.title;
    element.dataset.command = button.name;
    element.addEventListener("mousedown", (event) => event.preventDefault());
    element.addEventListener("click", () => {
      button.run();
      update();
    });
    bar.append(element);
    return element;
  });
  bar.append(input);
  document.body.append(bar);

  const place = () => {
    const frameRect = frame.getBoundingClientRect();
    const scale = frame.offsetWidth ? frameRect.width / frame.offsetWidth : 1;
    const rect = handle.element.getBoundingClientRect();
    const top = frameRect.top + (frame.clientTop + rect.top) * scale;
    const bottom = frameRect.top + (frame.clientTop + rect.bottom) * scale;
    const left = frameRect.left + (frame.clientLeft + rect.left) * scale;
    const above = top - bar.offsetHeight - 8;
    const maxLeft = Math.max(frameRect.left, frameRect.right - bar.offsetWidth);
    bar.style.left = `${Math.min(Math.max(left, frameRect.left), maxLeft)}px`;
    bar.style.top = `${above >= frameRect.top ? above : Math.min(bottom + 8, Math.max(frameRect.top, frameRect.bottom - bar.offsetHeight))}px`;
  };

  const update = () => {
    const state = handle.state();
    buttons.forEach((button, index) => {
      const element = elements[index]!;
      element.setAttribute("aria-pressed", String(button.active(state)));
      element.replaceChildren(createElement(button.icon(state), { "aria-hidden": "true" }));
    });
    place();
  };

  const view = frame.contentWindow;
  const unsubscribe = handle.subscribe(update);
  view?.addEventListener("scroll", place, true);
  view?.addEventListener("resize", place);
  document.defaultView?.addEventListener("resize", place);

  const remove = () => {
    unsubscribe();
    view?.removeEventListener("scroll", place, true);
    view?.removeEventListener("resize", place);
    document.defaultView?.removeEventListener("resize", place);
    bar.remove();
  };
  handle.editor.on("destroy", remove);
  update();
  return { element: bar, update, remove };
}
