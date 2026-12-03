import { api, fileOf, type EditBody } from "./api.ts";
import { showFormatBar, type FormatBar } from "./richtext/bar.ts";
import { richTextTarget, startRichText, type RichText } from "./richtext/richtext.ts";
import { editingText } from "./selection.ts";

export type EditingEvents = {
  onSaved: (message: string) => void;
  onError: (message: string) => void;
  onSelect?: (element: HTMLElement | null) => void;
  onReload?: () => void;
  frame?: HTMLIFrameElement;
};

export type Editing = {
  setEnabled: (enabled: boolean) => void;
  save: (edit: EditBody) => Promise<boolean>;
  detach: () => void;
};

const style = `
[data-pd-hover]{outline:1px dashed #3b82f6!important;outline-offset:2px;cursor:default}
[data-pd-selected]{outline:2px solid #2563eb!important;outline-offset:2px}
[data-pd-editing]{outline:2px solid #2563eb!important;outline-offset:2px;cursor:text;box-shadow:0 0 0 6px rgba(37,99,235,.12)!important}
`;

export function textsOf(element: Element): string[] {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode.nodeValue ?? "");
  return texts;
}

function locatedElement(target: EventTarget | null): HTMLElement | null {
  const element = (target as Node | null)?.nodeType === Node.ELEMENT_NODE ? (target as Element) : null;
  const located = element?.closest("[data-pd]");
  return located && located.tagName !== "HTML" && located.tagName !== "BODY" ? (located as HTMLElement) : null;
}

function editableBlock(target: EventTarget | null): HTMLElement | null {
  let element = (target as Node | null)?.nodeType === Node.ELEMENT_NODE ? (target as Element) : null;
  while (element && element.tagName !== "BODY") {
    const view = element.ownerDocument.defaultView!;
    if (element.hasAttribute("data-pd") && view.getComputedStyle(element).display !== "inline" && element.textContent?.trim())
      return element as HTMLElement;
    element = element.parentElement;
  }
  return null;
}

export function attachEditing(document: Document, events: EditingEvents): Editing {
  const sheet = document.createElement("style");
  sheet.setAttribute("data-pinedan", "");
  sheet.textContent = style;
  document.head.append(sheet);

  let enabled = true;
  let hovered: HTMLElement | null = null;
  let editing: { element: HTMLElement; original: string[]; html: string } | null = null;
  let rich: { handle: RichText; bar: FormatBar | null } | null = null;

  const save = async (edit: EditBody) => {
    const root = document.documentElement;
    try {
      const result = await api.edit({ ...edit, file: fileOf(document.location), hash: root.dataset.pdHash! });
      root.dataset.pdHash = result.hash;
      events.onSaved("Saved");
      return true;
    } catch (error) {
      events.onError((error as Error).message);
      return false;
    }
  };

  const setHover = (element: HTMLElement | null) => {
    hovered?.removeAttribute("data-pd-hover");
    hovered = element;
    if (element && element !== editing?.element && element !== rich?.handle.element) element.setAttribute("data-pd-hover", "");
  };

  const finish = async (keep: boolean) => {
    if (!editing) return;
    const { element, original, html } = editing;
    editing = null;
    if (editingText.peek() === element) editingText.value = null;
    element.removeAttribute("contenteditable");
    element.removeAttribute("data-pd-editing");
    const texts = textsOf(element);
    const revert = () => (element.innerHTML = html);
    if (!keep) return revert();
    if (texts.length !== original.length) {
      revert();
      return events.onError("Only text can change here for now. Your edit was undone.");
    }
    if (texts.every((text, index) => text === original[index])) return;
    if (!(await save({ kind: "texts", id: Number(element.dataset.pd), texts }))) revert();
  };

  const endRich = () => {
    if (!rich) return;
    const current = rich;
    rich = null;
    if (editingText.peek() === current.handle.element) editingText.value = null;
    current.bar?.remove();
    current.handle.commit();
  };

  const beginRich = (element: HTMLElement, x: number, y: number) => {
    setHover(null);
    const id = Number(element.dataset.pd);
    const close = () => {
      if (rich?.handle.element === element) {
        rich.bar?.remove();
        rich = null;
      }
      if (editingText.peek() === element) editingText.value = null;
    };
    const handle = startRichText(element, {
      at: { x, y },
      onCancel: close,
      onCommit: async (inner, base) => {
        close();
        if (inner === base) return;
        const root = document.documentElement;
        try {
          const result = await api.inner({ file: fileOf(document.location), hash: root.dataset.pdHash!, id, inner, base });
          root.dataset.pdHash = result.hash;
          events.onSaved("Saved");
          if (result.reload) events.onReload?.();
        } catch (error) {
          events.onError((error as Error).message);
          events.onReload?.();
        }
      },
    });
    rich = { handle, bar: events.frame ? showFormatBar(handle, events.frame) : null };
    editingText.value = element;
  };

  const begin = (element: HTMLElement, x: number, y: number) => {
    setHover(null);
    editing = { element, original: textsOf(element), html: element.innerHTML };
    element.setAttribute("contenteditable", "true");
    element.setAttribute("data-pd-editing", "");
    editingText.value = element;
    element.focus();
    const caret = document.caretPositionFromPoint?.(x, y);
    if (caret) document.getSelection()?.collapse(caret.offsetNode, caret.offset);
  };

  const listeners: [string, (event: any) => void][] = [
    ["mouseover", (event: MouseEvent) => enabled && setHover(editableBlock(event.target) ?? locatedElement(event.target))],
    ["mouseout", () => setHover(null)],
    [
      "click",
      (event: MouseEvent) => {
        if (!enabled) return;
        const target = (event.target as Node | null)?.nodeType === Node.ELEMENT_NODE ? (event.target as Element) : null;
        const richBlock = target ? richTextTarget(target) : null;
        if (rich && richBlock === rich.handle.element) return;
        event.preventDefault();
        const block = richBlock?.hasAttribute("data-pd") ? null : editableBlock(event.target);
        if (block && block === editing?.element) return;
        endRich();
        void finish(true);
        if (richBlock?.hasAttribute("data-pd")) beginRich(richBlock, event.clientX, event.clientY);
        else if (block) begin(block, event.clientX, event.clientY);
        events.onSelect?.((richBlock?.hasAttribute("data-pd") ? richBlock : null) ?? block ?? locatedElement(event.target));
      },
    ],
    [
      "keydown",
      (event: KeyboardEvent) => {
        if (!editing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          const element = editing.element;
          void finish(false);
          element.blur();
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          editing.element.blur();
        }
      },
    ],
    ["focusout", (event: FocusEvent) => event.target === editing?.element && void finish(true)],
    [
      "paste",
      (event: ClipboardEvent) => {
        if (!editing) return;
        event.preventDefault();
        document.execCommand("insertText", false, event.clipboardData?.getData("text/plain").replace(/\s*\n\s*/g, " ") ?? "");
      },
    ],
    ["drop", (event: DragEvent) => editing && event.preventDefault()],
  ];
  for (const [type, listener] of listeners) document.addEventListener(type, listener, true);

  return {
    setEnabled(next) {
      enabled = next;
      if (!next) {
        setHover(null);
        endRich();
        void finish(true);
      }
    },
    save,
    detach() {
      endRich();
      for (const [type, listener] of listeners) document.removeEventListener(type, listener, true);
      sheet.remove();
    },
  };
}
