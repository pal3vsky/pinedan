import { Window } from "happy-dom";

export const shell = new Window({ url: "http://localhost:8100/__pinedan/" });

for (const name of ["window", "document", "navigator", "DOMParser", "MutationObserver", "Node", "Element", "HTMLElement", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"])
  Object.assign(globalThis, { [name]: name === "window" ? shell : (shell as any)[name] });

export function mountFrame(html: string): { frame: HTMLIFrameElement; document: Document } {
  const frame = shell.document.createElement("iframe") as unknown as HTMLIFrameElement;
  shell.document.body.append(frame as any);
  const page = new Window({ url: "http://localhost:8100/index.html" });
  Object.defineProperty(frame, "contentWindow", { value: page });
  const document = page.document as unknown as Document;
  document.body.innerHTML = html;
  return { frame, document };
}
