import { parseFragment } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { blockPath, blockTree, blockType, blocks, validateInsert, type BlockNode, type NodeType } from "../core/blocks.ts";
import type { Site } from "../core/site.ts";
import { SourceError, hashSource } from "../core/source.ts";
import {
  duplicateElement,
  insertHtml,
  moveElement,
  removeElement,
  setStyleProperty,
  unwrapElement,
  wrapElements,
  type Position,
} from "../core/structure.ts";

type Element = DefaultTreeAdapterMap["element"];

export type StructureOp =
  | { kind: "remove"; id: number }
  | { kind: "insert"; target: number; position: Position; html: string }
  | { kind: "duplicate"; id: number }
  | { kind: "move"; id: number; target: number; position: Position }
  | { kind: "wrap"; ids: number[]; open: string; close: string }
  | { kind: "unwrap"; id: number }
  | { kind: "style"; id: number; prop: string; value: string | null };

export type StructureRequest = { file: string; hash: string; op: StructureOp };

function snippetType(snippet: string): NodeType {
  const element = parseFragment(snippet).childNodes.find((node): node is Element => "tagName" in node);
  return element ? blockType(element) : "raw";
}

function nodeAt(tree: BlockNode[], id: number): BlockNode {
  const path = blockPath(tree, id);
  if (!path) throw new SourceError(`no element ${id}`);
  return path.at(-1)!;
}

function check(problem: string | null) {
  if (problem) throw new SourceError(problem);
}

export function applyOp(html: string, op: StructureOp): string {
  const tree = blockTree(html);
  switch (op.kind) {
    case "remove":
      return removeElement(html, op.id);
    case "insert":
      check(validateInsert(tree, op.target, op.position, snippetType(op.html)));
      return insertHtml(html, { target: op.target, position: op.position }, op.html);
    case "duplicate":
      check(validateInsert(tree, op.id, "after", nodeAt(tree, op.id).type));
      return duplicateElement(html, op.id);
    case "move":
      check(validateInsert(tree, op.target, op.position, nodeAt(tree, op.id).type, op.id));
      return moveElement(html, op.id, { target: op.target, position: op.position });
    case "wrap": {
      const wrapper = snippetType(op.open + op.close);
      check(validateInsert(tree, op.ids[0] ?? -1, "before", wrapper));
      for (const id of op.ids) {
        const type = nodeAt(tree, id).type;
        if (!blocks[wrapper].canContain(type)) throw new SourceError(`${blocks[type].label} cannot go inside ${blocks[wrapper].label}`);
      }
      return wrapElements(html, op.ids, op.open, op.close);
    }
    case "unwrap":
      for (const child of nodeAt(tree, op.id).children) check(validateInsert(tree, op.id, "before", child.type, op.id));
      return unwrapElement(html, op.id);
    case "style":
      return setStyleProperty(html, op.id, op.prop, op.value);
    default:
      throw new SourceError("unknown structure op");
  }
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/structure": {
      POST: async (req) => {
        const { file, hash, op } = (await req.json()) as StructureRequest;
        try {
          const before = await site.read(file);
          if (hashSource(before) !== hash) throw new SourceError("file changed on disk, reload the page");
          const after = applyOp(before, op);
          if (after !== before) await Bun.write(site.resolve(file), after);
          return Response.json({ file, hash: hashSource(after) });
        } catch (error) {
          if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
          throw error;
        }
      },
    },
  };
}
