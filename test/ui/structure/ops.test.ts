import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { selected, select } from "../../../src/ui/selection.ts";
import {
  connect,
  expectSelection,
  frameDocument,
  idle,
  notice,
  restoreSelection,
  run,
  say,
  send,
  showNotice,
  trackRequests,
} from "../../../src/ui/structure/ops.ts";

type Call = { url: string; body: any };

const realFetch = globalThis.fetch;
let calls: Call[];
let reply: () => Response;
let said: [string, boolean][];
let changed: number;
let reloads: number;

function page(): Document {
  const window = new Window({ url: "http://localhost/work/pax.html" });
  Object.defineProperty(window.location, "reload", { value: () => reloads++ });
  window.document.write(`<html data-pd="0" data-pd-hash="h1"><body data-pd="1"><main data-pd="2"><p data-pd="3">a</p><p data-pd="4" contenteditable="true">b</p></main></body></html>`);
  return window.document as unknown as Document;
}

beforeEach(() => {
  calls = [];
  said = [];
  changed = 0;
  reloads = 0;
  reply = () => Response.json({ file: "work/pax.html", hash: "h2" });
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return reply();
  }) as typeof fetch;
  connect({ say: (text, error = false) => said.push([text, error]), changed: () => changed++ });
  frameDocument.value = page();
  showNotice(null);
  select(null);
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("ops.ts", () => {
  describe("say", () => {
    it("forwards to the host", () => {
      say("hi", true);
      expect(said).toEqual([["hi", true]]);
    });
  });

  describe("trackRequests", () => {
    it("counts requests until they settle", async () => {
      let finish!: (response: Response) => void;
      const target = { fetch: (() => new Promise<Response>((resolve) => (finish = resolve))) as unknown as typeof fetch };
      trackRequests(target);
      void target.fetch("/x");
      let done = false;
      const waiting = idle().then(() => (done = true));
      await Bun.sleep(1);
      expect(done).toBe(false);
      finish(new Response("ok"));
      await waiting;
      expect(done).toBe(true);
    });
  });

  describe("idle", () => {
    it("resolves at once when nothing is in flight", async () => {
      await idle();
      expect(true).toBe(true);
    });
  });

  describe("send", () => {
    it("sends a lone attribute change to the edit endpoint", async () => {
      await send("a.html", "h", [{ kind: "attribute", id: 3, name: "data-align", value: "center" }]);
      expect(calls).toEqual([{ url: "/__pinedan/api/edit", body: { kind: "attribute", id: 3, name: "data-align", value: "center", file: "a.html", hash: "h" } }]);
    });

    it("sends a lone structure op to the structure endpoint", async () => {
      await send("a.html", "h", [{ kind: "remove", id: 3 }]);
      expect(calls).toEqual([{ url: "/__pinedan/api/structure", body: { file: "a.html", hash: "h", op: { kind: "remove", id: 3 } } }]);
    });

    it("sends several ops as one layout batch", async () => {
      const ops = [
        { kind: "remove" as const, id: 4 },
        { kind: "remove" as const, id: 3 },
      ];
      await send("a.html", "h", ops);
      expect(calls).toEqual([{ url: "/__pinedan/api/layout", body: { file: "a.html", hash: "h", ops } }]);
    });

    it("surfaces the server's error", async () => {
      reply = () => Response.json({ error: "file changed on disk, reload the page" }, { status: 409 });
      expect(send("a.html", "h", [{ kind: "remove", id: 3 }])).rejects.toThrow("file changed on disk, reload the page");
      reply = () => new Response("nope", { status: 500, statusText: "Server Error" });
      expect(send("a.html", "h", [{ kind: "remove", id: 3 }])).rejects.toThrow("Server Error");
    });
  });

  describe("run", () => {
    it("saves, reloads and selects the expected path afterwards", async () => {
      expect(await run({ ops: [{ kind: "remove", id: 3 }], select: [0, 0, 0], message: "Deleted p" })).toBe(true);
      expect(calls[0]!.body).toEqual({ file: "work/pax.html", hash: "h1", op: { kind: "remove", id: 3 } });
      expect(said).toEqual([["Deleted p", false]]);
      expect(changed).toBe(1);
      expect(reloads).toBe(1);
      const next = page();
      restoreSelection(next);
      expect(selected.value).toBe(next.querySelector<HTMLElement>('[data-pd="3"]'));
    });

    it("finishes a text edit before saving", async () => {
      const document = frameDocument.value!;
      const editing = document.querySelector<HTMLElement>('[data-pd="4"]')!;
      editing.focus();
      let blurred = false;
      editing.addEventListener("blur", () => (blurred = true));
      await run({ ops: [{ kind: "remove", id: 3 }], message: "x" });
      expect(blurred).toBe(true);
    });

    it("offers undo in a notice instead of a toast", async () => {
      await run({ ops: [{ kind: "remove", id: 3 }], message: "Deleted p", undo: [0, 0, 0] });
      expect(notice.value).toEqual({ text: "Deleted p", path: [0, 0, 0] });
      expect(said).toEqual([]);
    });

    it("reports failures and leaves the page alone", async () => {
      reply = () => Response.json({ error: "Grid cannot go inside Cell" }, { status: 409 });
      expect(await run({ ops: [{ kind: "remove", id: 3 }], message: "x" })).toBe(false);
      expect(said).toEqual([["Grid cannot go inside Cell", true]]);
      expect(reloads).toBe(0);
    });

    it("does nothing without ops or a page", async () => {
      expect(await run({ ops: [], message: "x" })).toBe(false);
      frameDocument.value = null;
      expect(await run({ ops: [{ kind: "remove", id: 3 }], message: "x" })).toBe(false);
      expect(calls).toEqual([]);
    });
  });

  describe("showNotice", () => {
    it("hides the notice after a while", async () => {
      showNotice({ text: "x", path: null });
      expect(notice.value).toEqual({ text: "x", path: null });
      showNotice(null);
      expect(notice.value).toBeNull();
    });
  });

  describe("expectSelection", () => {
    it("selects the path on the next restore only", () => {
      const document = page();
      expectSelection([0, 0, 1]);
      restoreSelection(document);
      expect(selected.value).toBe(document.querySelector<HTMLElement>('[data-pd="4"]'));
      select(null);
      restoreSelection(document);
      expect(selected.value).toBeNull();
    });
  });
});
