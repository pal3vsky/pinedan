import { showFormatBar } from "../../src/ui/richtext/bar.ts";
import { richTextTarget, startRichText, type RichText } from "../../src/ui/richtext/richtext.ts";

type Log = { kind: "commit" | "cancel" | "saved" | "error"; detail?: unknown };

const frame = document.querySelector("iframe")!;
const log: Log[] = [];
let active: RichText | null = null;
Object.assign(window, { pinedanLog: log, pinedanActive: () => active });

async function save(element: HTMLElement, inner: string, base: string) {
  const document = element.ownerDocument;
  const root = document.documentElement;
  const response = await fetch("/__pinedan/api/inner", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file: "index.html", hash: root.dataset.pdHash, id: Number(element.dataset.pd), inner, base }),
  });
  const result = await response.json();
  if (!response.ok) return log.push({ kind: "error", detail: result });
  root.dataset.pdHash = result.hash;
  log.push({ kind: "saved", detail: result });
}

frame.addEventListener("load", () => {
  const document = frame.contentDocument!;
  document.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      if (active) return;
      const target = richTextTarget(event.target as Element);
      if (!target) return;
      const handle = startRichText(target, {
        at: { x: event.clientX, y: event.clientY },
        onCommit: (inner, base) => {
          active = null;
          log.push({ kind: "commit", detail: { inner, base } });
          void save(target, inner, base);
        },
        onCancel: () => {
          active = null;
          log.push({ kind: "cancel" });
        },
      });
      active = handle;
      showFormatBar(handle, frame);
    },
    true,
  );
});
