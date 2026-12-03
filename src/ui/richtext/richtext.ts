import { Editor, Extension, Node, type AnyExtension } from "@tiptap/core";
import Link from "@tiptap/extension-link";
import TextAlign from "@tiptap/extension-text-align";
import { DOMSerializer } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";

export type Align = "left" | "center" | "right";

export type Heading = 1 | 2 | 3 | "paragraph";

export type RichTextState = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  link: string | null;
  align: Align;
  heading: Heading | null;
  bulletList: boolean;
  orderedList: boolean;
  blocks: boolean;
};

export type RichTextOptions = {
  onCommit(innerHtml: string, baseHtml: string): void;
  onCancel(): void;
  at?: { x: number; y: number };
};

export type RichText = {
  element: HTMLElement;
  editor: Editor;
  bold(): void;
  italic(): void;
  underline(): void;
  link(href: string | null): void;
  align(align: Align): void;
  heading(heading: Heading): void;
  bulletList(): void;
  orderedList(): void;
  state(): RichTextState;
  subscribe(listener: () => void): () => void;
  hold(held: boolean): void;
  focus(): void;
  commit(): void;
  cancel(): void;
};

export const allowedTags = new Set(["P", "H1", "H2", "H3", "STRONG", "EM", "U", "A", "BR", "UL", "OL", "LI"]);
const textblockTags = new Set(["P", "H1", "H2", "H3", "LI"]);
const blockTags = new Set(["P", "H1", "H2", "H3", "UL", "OL"]);
const aligns: Align[] = ["left", "center", "right"];
const levels = [1, 2, 3] as const;
const kept = new Set(["data-pd-selected"]);

const style = `
[data-pd-richtext]{white-space:pre-wrap;word-wrap:break-word;outline:2px solid #3b82f6!important;outline-offset:2px;cursor:text}
[data-pd-richtext] .ProseMirror-trailingBreak{display:inline}
`;

export function isRichTextSafe(element: Element): boolean {
  return [...element.querySelectorAll("*")].every((child) => allowedTags.has(child.tagName));
}

export function richTextTarget(target: Element | null): HTMLElement | null {
  const textblock = target?.closest("p, h1, h2, h3, li");
  if (!textblock) return null;
  const block = textblock.tagName === "LI" ? textblock.closest("ul, ol")! : textblock;
  const container = block.parentElement;
  if (
    container &&
    container.tagName !== "BODY" &&
    [...container.children].every((child) => blockTags.has(child.tagName)) &&
    isRichTextSafe(container)
  )
    return container as HTMLElement;
  return isRichTextSafe(textblock) ? (textblock as HTMLElement) : null;
}

export function sanitizePaste(html: string): string {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  for (const element of body.querySelectorAll("*"))
    for (const name of element.getAttributeNames()) if (!(element.tagName === "A" && name === "href")) element.removeAttribute(name);
  return body.innerHTML;
}

export function serialize(editor: Editor): string {
  const container = document.implementation.createHTMLDocument().createElement("div");
  container.append(DOMSerializer.fromSchema(editor.schema).serializeFragment(editor.state.doc.content, { document: container.ownerDocument }));
  for (const item of container.querySelectorAll("li")) {
    const paragraphs = [...item.children].filter((child) => child.tagName === "P");
    if (paragraphs.length === 1 && item.firstElementChild === paragraphs[0]) paragraphs[0]!.replaceWith(...paragraphs[0]!.childNodes);
  }
  return container.innerHTML;
}

function extensionsFor(blocks: boolean, keys: AnyExtension): AnyExtension[] {
  const link = Link.extend({ priority: 50 }).configure({ openOnClick: false, autolink: false, HTMLAttributes: { target: null, rel: null, class: null } });
  const shared = { blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, trailingNode: false, dropcursor: false, gapcursor: false, link: false } as const;
  if (blocks)
    return [StarterKit.configure({ ...shared, heading: { levels: [1, 2, 3] } }), link, TextAlign.configure({ types: ["heading", "paragraph"], alignments: aligns }), keys];
  return [
    StarterKit.configure({ ...shared, document: false, paragraph: false, heading: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false }),
    link,
    Node.create({ name: "doc", topNode: true, content: "inline*" }),
    keys,
  ];
}

function defaultAlign(element: HTMLElement): Align {
  const value = element.ownerDocument.defaultView!.getComputedStyle(element).textAlign;
  return value === "center" ? "center" : value === "right" || value === "end" ? "right" : "left";
}

export function startRichText(element: HTMLElement, options: RichTextOptions): RichText {
  const document = element.ownerDocument;
  const blocks = !textblockTags.has(element.tagName);
  const originalInner = element.innerHTML;
  const originalAttributes = [...element.attributes].map((attribute) => [attribute.name, attribute.value] as const);
  const fallbackAlign = defaultAlign(element);
  const sheet = document.createElement("style");
  sheet.setAttribute("data-pinedan", "");
  sheet.textContent = style;
  document.head.append(sheet);

  let held = false;
  let done = false;

  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    const next = keep ? serialize(editor) : base;
    editor.destroy();
    for (const name of element.getAttributeNames()) if (!kept.has(name)) element.removeAttribute(name);
    for (const [name, value] of originalAttributes) if (!kept.has(name)) element.setAttribute(name, value);
    sheet.remove();
    if (next === base) {
      element.innerHTML = originalInner;
      options.onCancel();
    } else {
      element.innerHTML = next;
      options.onCommit(next, base);
    }
  };

  const keys = Extension.create({
    name: "pinedanKeys",
    priority: 1000,
    addKeyboardShortcuts: () => ({
      Escape: () => (queueMicrotask(() => finish(false)), true),
      ...(blocks ? {} : { Enter: () => (queueMicrotask(() => finish(true)), true) }),
    }),
  });

  const editor = new Editor({
    element: { mount: element },
    content: originalInner,
    injectCSS: false,
    autofocus: false,
    extensions: extensionsFor(blocks, keys),
    editorProps: { attributes: { "data-pd-richtext": "" }, transformPastedHTML: sanitizePaste },
  });
  const base = serialize(editor);

  editor.on("blur", () => queueMicrotask(() => !held && !editor.isFocused && finish(true)));

  const chain = () => editor.chain().focus();

  const handle: RichText = {
    element,
    editor,
    bold: () => void chain().toggleBold().run(),
    italic: () => void chain().toggleItalic().run(),
    underline: () => void chain().toggleUnderline().run(),
    link(href) {
      if (!href) return void chain().extendMarkRange("link").unsetLink().run();
      if (editor.state.selection.empty && !editor.isActive("link"))
        return void chain().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
      chain().extendMarkRange("link").setLink({ href }).run();
    },
    align(align) {
      if (!blocks) return;
      if (align === fallbackAlign) chain().unsetTextAlign().run();
      else chain().setTextAlign(align).run();
    },
    heading(heading) {
      if (!blocks) return;
      if (heading === "paragraph") chain().setParagraph().run();
      else chain().setHeading({ level: heading }).run();
    },
    bulletList: () => void (blocks && chain().toggleBulletList().run()),
    orderedList: () => void (blocks && chain().toggleOrderedList().run()),
    state: () => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      link: editor.isActive("link") ? (editor.getAttributes("link").href as string) : null,
      align: aligns.find((align) => editor.isActive({ textAlign: align })) ?? fallbackAlign,
      heading: !blocks ? null : (levels.find((level) => editor.isActive("heading", { level })) ?? (editor.isActive("paragraph") ? "paragraph" : null)),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      blocks,
    }),
    subscribe(listener) {
      editor.on("transaction", listener);
      return () => void editor.off("transaction", listener);
    },
    hold(next) {
      held = next;
    },
    focus: () => void editor.commands.focus(),
    commit: () => finish(true),
    cancel: () => finish(false),
  };

  const position = options.at && editor.view.posAtCoords({ left: options.at.x, top: options.at.y });
  if (position) editor.commands.setTextSelection(position.pos);
  editor.commands.focus(position ? null : "end");
  editor.view.focus();
  return handle;
}
