import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { annotate } from "../../../src/core/source.ts";
import { applyOp } from "../../../src/routes/structure.ts";
import {
  actionTarget,
  canDrag,
  domTree,
  dropSlot,
  edgeAt,
  elementAtPath,
  idOf,
  indexAt,
  innerOf,
  insertChoices,
  insertSlot,
  isFlow,
  isKitPage,
  isNoop,
  isSection,
  locatedChildren,
  locatedParent,
  moveSlot,
  nodeType,
  pathAfterMove,
  pathAfterRemove,
  pathOf,
  sectionSlot,
  slotLine,
  slotOf,
  slotPath,
  slotPlace,
  flowTypes,
  pickSlot,
  contextTarget,
} from "../../../src/ui/structure/model.ts";

const kit = await Bun.file(`${import.meta.dir}/../../core/fixtures/blocks.html`).text();
const legacy = `<!doctype html><html><head><title>x</title></head><body><main><article><h1>A</h1><p class="meta">B</p></article></main></body></html>`;
const emptyMain = `<!doctype html><html><head></head><body><header data-block="band" data-role="header"><div data-inner></div></header><main></main></body></html>`;
const bare = `<!doctype html><html><head></head><body><div data-block="band"><div data-inner><div data-block="text"><p>x</p></div></div></div></body></html>`;

function load(html: string): Document {
  const window = new Window();
  window.document.write(annotate(html));
  return window.document as unknown as Document;
}

function one(document: Document, selector: string, nth = 0): HTMLElement {
  return document.querySelectorAll<HTMLElement>(selector)[nth]!;
}

function box(element: Element, top: number, height: number, left = 0, width = 100) {
  element.getBoundingClientRect = () => ({ top, height, bottom: top + height, left, width, right: left + width, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
}

function reload(document: Document, op: Parameters<typeof applyOp>[1]): Document {
  return load(applyOp(document.documentElement.outerHTML.replace(/ data-pd(-hash)?="[^"]*"/g, ""), op));
}

describe("model.ts", () => {
  const document = load(kit);
  const header = one(document, "header");
  const section = one(document, "section");
  const inner = one(document, "section [data-inner]");
  const title = one(document, "section [data-block=text]");
  const grid = one(document, "[data-block=grid]");
  const cell = one(document, "[data-block=cell]");
  const image = one(document, "[data-block=image]");
  const spacer = one(document, "[data-block=spacer]");
  const divider = one(document, "[data-block=divider]");

  describe("idOf", () => {
    it("reads the data-pd index", () => {
      expect(idOf(document.documentElement)).toBe(0);
    });
  });

  describe("nodeType", () => {
    it("classifies blocks, inner wrappers and raw markup", () => {
      expect([header, inner, title, grid, cell, image, spacer, divider].map(nodeType)).toEqual(["band", "inner", "text", "grid", "cell", "image", "spacer", "divider"]);
      expect(nodeType(one(document, "h2"))).toBe("raw");
    });
  });

  describe("locatedChildren", () => {
    it("lists the nearest annotated descendants", () => {
      expect(locatedChildren(inner)).toEqual([title, grid, spacer, divider]);
    });

    it("looks through unannotated wrappers", () => {
      const wrapper = document.createElement("div");
      const child = document.createElement("span");
      child.setAttribute("data-pd", "999");
      wrapper.append(child);
      const host = document.createElement("div");
      host.append(wrapper);
      expect(locatedChildren(host)).toEqual([child]);
    });
  });

  describe("locatedParent", () => {
    it("finds the nearest annotated ancestor", () => {
      expect(locatedParent(title)).toBe(inner);
      expect(locatedParent(document.documentElement)).toBeNull();
    });
  });

  describe("domTree", () => {
    it("mirrors the annotated tree with block types", () => {
      const [root] = domTree(document);
      expect(root!.tag).toBe("html");
      const body = root!.children.find((node) => node.tag === "body")!;
      expect(body.children.map((node) => node.type)).toEqual(["band", "raw", "band"]);
    });
  });

  describe("isFlow", () => {
    it("is true for inner wrappers and cells only", () => {
      expect([inner, cell, grid, null].map(isFlow)).toEqual([true, true, false, false]);
    });
  });

  describe("isSection", () => {
    it("is true for bands without a role", () => {
      expect([section, header, title, null].map(isSection)).toEqual([true, false, false, false]);
    });
  });

  describe("isKitPage", () => {
    it("detects pages with bands", () => {
      expect(isKitPage(document)).toBe(true);
      expect(isKitPage(load(legacy))).toBe(false);
    });
  });

  describe("actionTarget", () => {
    it("lifts markup inside a leaf block to the block", () => {
      expect(actionTarget(one(document, "h2"))).toBe(title);
      expect(actionTarget(one(document, "nav a"))).toBe(one(document, "nav"));
    });

    it("maps an inner wrapper to its band", () => {
      expect(actionTarget(inner)).toBe(section);
    });

    it("keeps blocks and raw markup as they are", () => {
      expect(actionTarget(grid)).toBe(grid);
      const page = load(legacy);
      expect(actionTarget(one(page, "p"))).toBe(one(page, "p"));
    });

    it("never targets the page itself", () => {
      expect(actionTarget(document.body)).toBeNull();
      expect(actionTarget(document.documentElement)).toBeNull();
      expect(actionTarget(null)).toBeNull();
    });
  });

  describe("innerOf", () => {
    it("finds the band's inner wrapper", () => {
      expect(innerOf(section)).toBe(inner);
      expect(innerOf(title)).toBeNull();
    });
  });

  describe("canDrag", () => {
    it("allows sections and flow children", () => {
      expect([section, title, image, grid].map(canDrag)).toEqual([true, true, true, true]);
      expect([header, cell, inner, one(document, "h2")].map(canDrag)).toEqual([false, false, false, false]);
    });
  });

  describe("pathOf", () => {
    it("indexes annotated children from the root", () => {
      expect(pathOf(document.documentElement)).toEqual([]);
      expect(pathOf(title)).toEqual([1, 1, 0, 0, 0]);
    });
  });

  describe("elementAtPath", () => {
    it("inverts pathOf", () => {
      for (const element of [title, grid, cell, image, divider]) expect(elementAtPath(document, pathOf(element))).toBe(element);
    });

    it("returns null for a missing path", () => {
      expect(elementAtPath(document, [9, 9])).toBeNull();
    });
  });

  describe("slotOf", () => {
    it("is the index before or after the element", () => {
      expect(slotOf(grid, "top")).toEqual({ parent: inner, index: 1 });
      expect(slotOf(grid, "bottom")).toEqual({ parent: inner, index: 2 });
      expect(slotOf(document.documentElement, "top")).toBeNull();
    });
  });

  describe("slotPlace", () => {
    it("inserts before the child at the index", () => {
      expect(slotPlace({ parent: inner, index: 1 })).toEqual({ target: idOf(grid), position: "before" });
    });

    it("inserts after the last child at the end", () => {
      expect(slotPlace({ parent: inner, index: 4 })).toEqual({ target: idOf(divider), position: "after" });
    });

    it("appends to an empty parent", () => {
      const page = load(emptyMain);
      expect(slotPlace({ parent: one(page, "main"), index: 0 })).toEqual({ target: idOf(one(page, "main")), position: "append" });
    });

    it("ignores the moving element", () => {
      expect(slotPlace({ parent: inner, index: 2 }, title)).toEqual({ target: idOf(spacer), position: "before" });
      expect(slotPlace({ parent: inner, index: 4 }, divider)).toEqual({ target: idOf(spacer), position: "after" });
    });
  });

  describe("pathAfterMove", () => {
    it("shifts down within the same parent", () => {
      expect(pathAfterMove([1, 0, 0], [1, 0], 3)).toEqual([1, 0, 2]);
      expect(pathAfterMove([1, 0, 2], [1, 0], 0)).toEqual([1, 0, 0]);
    });

    it("shifts a later sibling branch up", () => {
      expect(pathAfterMove([1, 0], [1, 2, 0], 1)).toEqual([1, 1, 0, 1]);
    });

    it("leaves unrelated branches alone", () => {
      expect(pathAfterMove([1, 3], [1, 2, 0], 1)).toEqual([1, 2, 0, 1]);
      expect(pathAfterMove([2, 0], [1], 0)).toEqual([1, 0]);
    });
  });

  describe("slotPath", () => {
    it("matches the element the server puts there", () => {
      const moves = [
        { element: title, slot: { parent: cell, index: 1 } },
        { element: divider, slot: { parent: inner, index: 0 } },
        { element: image, slot: { parent: inner, index: 4 } },
        { element: spacer, slot: { parent: one(document, "[data-block=cell]", 2), index: 0 } },
      ];
      for (const { element, slot } of moves) {
        const next = reload(document, { kind: "move", id: idOf(element), ...slotPlace(slot, element) });
        expect(elementAtPath(next, slotPath(slot, element))!.outerHTML.replace(/ data-pd="\d+"/g, "")).toBe(element.outerHTML.replace(/ data-pd="\d+"/g, ""));
      }
    });

    it("points at the inserted element", () => {
      const slot = { parent: inner, index: 2 };
      const next = reload(document, { kind: "insert", ...slotPlace(slot), html: `<hr data-block="divider" id="new">` });
      expect(elementAtPath(next, slotPath(slot))!.id).toBe("new");
    });
  });

  describe("isNoop", () => {
    it("is true right before or after the element itself", () => {
      expect(isNoop({ parent: inner, index: 1 }, grid)).toBe(true);
      expect(isNoop({ parent: inner, index: 2 }, grid)).toBe(true);
      expect(isNoop({ parent: inner, index: 3 }, grid)).toBe(false);
      expect(isNoop({ parent: cell, index: 0 }, grid)).toBe(false);
    });
  });

  describe("moveSlot", () => {
    it("steps over the previous or next sibling", () => {
      expect(moveSlot(grid, -1)).toEqual({ parent: inner, index: 0 });
      expect(moveSlot(grid, 1)).toEqual({ parent: inner, index: 3 });
    });

    it("stops at the ends", () => {
      expect(moveSlot(title, -1)).toBeNull();
      expect(moveSlot(divider, 1)).toBeNull();
      expect(moveSlot(document.documentElement, 1)).toBeNull();
    });
  });

  describe("pathAfterRemove", () => {
    it("selects the next sibling, else the previous, else the parent", () => {
      expect(pathAfterRemove(grid)).toEqual(pathOf(grid));
      expect(pathAfterRemove(divider)).toEqual(pathOf(spacer));
      expect(pathAfterRemove(image)).toEqual(pathOf(cell));
    });
  });

  describe("insertChoices", () => {
    it("explains why a type cannot go in a slot", () => {
      const choices = insertChoices(domTree(document), { parent: cell, index: 1 }, flowTypes);
      expect(choices.map((choice) => choice.type)).toEqual(flowTypes);
      expect(choices.find((choice) => choice.type === "grid")!.problem).toBe("Grid cannot go inside Cell");
      expect(choices.find((choice) => choice.type === "text")!.problem).toBeNull();
    });
  });

  describe("insertSlot", () => {
    it("appends inside a selected flow or band", () => {
      expect(insertSlot(document, cell)).toEqual({ parent: cell, index: 1 });
      expect(insertSlot(document, section)).toEqual({ parent: inner, index: 4 });
    });

    it("goes after a selected flow child", () => {
      expect(insertSlot(document, grid)).toEqual({ parent: inner, index: 2 });
    });

    it("refuses other selections", () => {
      expect(insertSlot(document, one(document, "h2"))).toBeNull();
      expect(insertSlot(document, one(document, "main"))).toBeNull();
    });

    it("falls back to the end of the last section", () => {
      expect(insertSlot(document, null)).toEqual({ parent: inner, index: 4 });
      expect(insertSlot(load(emptyMain), null)).toBeNull();
    });

    it("needs an inner wrapper in a band", () => {
      const page = load(`<!doctype html><html><head></head><body><main><section data-block="band"></section></main></body></html>`);
      expect(insertSlot(page, one(page, "section"))).toBeNull();
    });
  });

  describe("sectionSlot", () => {
    it("goes after the section around the selection", () => {
      expect(sectionSlot(document, image)).toEqual({ parent: one(document, "main"), index: 1 });
    });

    it("appends to main otherwise", () => {
      expect(sectionSlot(document, null)).toEqual({ parent: one(document, "main"), index: 1 });
      const page = load(legacy);
      expect(sectionSlot(page, null)).toEqual({ parent: one(page, "main"), index: 1 });
      expect(sectionSlot(load(bare), null)).toBeNull();
    });
  });

  describe("indexAt", () => {
    it("counts children whose middle is above the point", () => {
      const page = load(kit);
      const flow = one(page, "section [data-inner]");
      locatedChildren(flow).forEach((child, index) => box(child, index * 100, 80));
      expect(indexAt(flow, -5)).toBe(0);
      expect(indexAt(flow, 50)).toBe(1);
      expect(indexAt(flow, 1000)).toBe(4);
    });
  });

  describe("edgeAt", () => {
    it("splits the element at its middle", () => {
      const element = document.createElement("div");
      box(element, 100, 50);
      expect(edgeAt(element, 110)).toBe("top");
      expect(edgeAt(element, 140)).toBe("bottom");
    });
  });

  describe("dropSlot", () => {
    const page = load(kit);
    const tree = domTree(page);
    const flow = one(page, "section [data-inner]");
    const [heading, table, gap, line] = locatedChildren(flow) as HTMLElement[];
    locatedChildren(flow).forEach((child, index) => box(child, index * 100, 80));
    const cells = Array.from(page.querySelectorAll<HTMLElement>("[data-block=cell]"));
    const picture = one(page, "[data-block=image]");
    const band = one(page, "section");
    const top = one(page, "header");
    box(band, 0, 400);
    box(top, -100, 100);

    it("drops before or after a flow child by pointer edge", () => {
      expect(dropSlot(tree, heading!, gap!, 205)).toEqual({ parent: flow, index: 2 });
      expect(dropSlot(tree, heading!, line!, 390)).toEqual({ parent: flow, index: 4 });
    });

    it("drops into a cell at the pointer", () => {
      box(picture, 100, 50);
      expect(dropSlot(tree, heading!, cells[0]!, 200)).toEqual({ parent: cells[0]!, index: 1 });
    });

    it("drops into a band's inner flow", () => {
      expect(dropSlot(tree, line!, band, 50)).toEqual({ parent: flow, index: 1 });
      expect(dropSlot(tree, heading!, top, -50)).toEqual({ parent: one(page, "header [data-inner]"), index: 0 });
    });

    it("drops into an inner flow between children", () => {
      expect(dropSlot(tree, heading!, flow, 390)).toEqual({ parent: flow, index: 4 });
    });

    it("refuses drops that the block rules forbid", () => {
      expect(dropSlot(tree, table!, cells[1]!, 10)).toBeNull();
      expect(dropSlot(tree, picture, cells[0]!, 10)).toBeNull();
    });

    it("refuses dropping onto itself or into itself", () => {
      expect(dropSlot(tree, table!, table!, 150)).toBeNull();
      expect(dropSlot(tree, table!, cells[0]!, 150)).toBeNull();
      expect(dropSlot(tree, table!, heading!, 70)).toBeNull();
    });

    it("moves sections only next to sections", () => {
      const twice = load(kit.replace("</main>", `<section data-block="band"><div data-inner></div></section>\n</main>`));
      const [first, second] = Array.from(twice.querySelectorAll<HTMLElement>("section"));
      box(first!, 0, 100);
      box(second!, 100, 100);
      expect(dropSlot(domTree(twice), second!, first!, 10)).toEqual({ parent: one(twice, "main"), index: 0 });
      expect(dropSlot(domTree(twice), second!, one(twice, "header"), 10)).toBeNull();
      expect(dropSlot(domTree(twice), second!, one(twice, "[data-block=text]"), 10)).toBeNull();
    });

    it("ignores raw targets", () => {
      expect(dropSlot(tree, heading!, one(page, "h2"), 10)).toBeNull();
    });
  });

  describe("slotLine", () => {
    const page = load(kit);
    const flow = one(page, "section [data-inner]");
    box(flow, 0, 420, 10, 200);
    locatedChildren(flow).forEach((child, index) => box(child, 20 + index * 100, 80));

    it("sits between two children", () => {
      expect(slotLine({ parent: flow, index: 1 })).toEqual({ left: 10, width: 200, y: 110 });
    });

    it("sits just above the first and below the last child", () => {
      expect(slotLine({ parent: flow, index: 0 }).y).toBe(12);
      expect(slotLine({ parent: flow, index: 4 }).y).toBe(408);
    });

    it("centres in an empty parent", () => {
      const empty = one(page, "[data-block=spacer]");
      box(empty, 100, 50, 0, 40);
      expect(slotLine({ parent: empty, index: 0 })).toEqual({ left: 0, width: 40, y: 125 });
    });
  });

  describe("pickSlot", () => {
    const page = load(kit);
    const tree = domTree(page);
    const picture = one(page, "[data-block=image]");
    const heading = one(page, "section [data-block=text]");
    box(heading, 0, 80);
    box(one(page, "h2"), 0, 40);

    it("climbs from the clicked markup to the nearest valid spot", () => {
      expect(pickSlot(tree, picture, one(page, "h2"), 70)).toEqual({ parent: one(page, "section [data-inner]"), index: 1 });
    });

    it("refuses clicks on the block itself", () => {
      expect(pickSlot(tree, picture, one(page, "img"), 10)).toBeNull();
    });

    it("refuses when nothing up the chain accepts it", () => {
      expect(pickSlot(tree, one(page, "[data-block=grid]"), one(page, "body"), 10)).toBeNull();
    });

    it("moves raw markup next to raw markup", () => {
      const legacyPage = load(`<!doctype html><html><head></head><body><main><h1>A</h1><div class="grid"><a href="a.jpg"><img src="a.jpg"></a><a href="b.jpg"><img src="b.jpg"></a></div></main></body></html>`);
      const link = one(legacyPage, "a", 1);
      const title = one(legacyPage, "h1");
      box(title, 0, 40);
      expect(pickSlot(domTree(legacyPage), link, title, 30)).toEqual({ parent: one(legacyPage, "main"), index: 1 });
      expect(pickSlot(domTree(legacyPage), link, title, 5)).toEqual({ parent: one(legacyPage, "main"), index: 0 });
      box(one(legacyPage, "a"), 50, 40);
      expect(pickSlot(domTree(legacyPage), link, one(legacyPage, "a"), 80)).toBeNull();
      expect(pickSlot(domTree(legacyPage), link, one(legacyPage, "a"), 60)).toEqual({ parent: one(legacyPage, ".grid"), index: 0 });
      expect(pickSlot(domTree(legacyPage), link, one(legacyPage, "img"), 60)).toEqual({ parent: one(legacyPage, ".grid"), index: 0 });
    });
  });

  describe("contextTarget", () => {
    it("picks the link around a lone raw image", () => {
      const legacyPage = load(`<!doctype html><html><head></head><body><main><a href="a.jpg"><img src="a.jpg"></a><a href="x">see <img src="b.jpg"></a><p><img src="c.jpg"></p></main></body></html>`);
      expect(contextTarget(one(legacyPage, "img"))).toBe(one(legacyPage, "a"));
      expect(contextTarget(one(legacyPage, "img", 1))).toBe(one(legacyPage, "img", 1));
      expect(contextTarget(one(legacyPage, "img", 2))).toBe(one(legacyPage, "img", 2));
    });

    it("uses the kit block for kit images and other markup", () => {
      expect(contextTarget(one(document, "img"))).toBe(image);
      expect(contextTarget(one(document, "h2"))).toBe(title);
      expect(contextTarget(null)).toBeNull();
    });
  });
});
