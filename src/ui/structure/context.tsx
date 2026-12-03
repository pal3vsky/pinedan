import { useLayoutEffect, useRef } from "preact/hooks";
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Copy, CornerLeftUp, Grid3x3, Move, Plus, Trash2, type IconNode } from "lucide";
import type { Align } from "../../kit/templates.ts";
import { formatKeys } from "../keymap.ts";
import { select } from "../selection.ts";
import { Icon } from "../shell/icon.tsx";
import { mac } from "../shell/palette.tsx";
import { aligns, canAlign, currentAlign } from "../layout/align.ts";
import { alignBlock, duplicateBlock, labelOf, moveBlock, parentTarget, removeBlock } from "./actions.ts";
import { isFixed, isFlow, locatedParent, nodeType, slotOf } from "./model.ts";
import { contextMenu, picking, startPick, stopPick } from "./pick.ts";
import { menu, picker } from "./state.ts";

const alignIcons: Record<Align, IconNode> = { left: AlignLeft, center: AlignCenter, right: AlignRight };

function close() {
  contextMenu.value = null;
}

function Item({ icon, label, keys, onClick }: { icon: IconNode; label: string; keys?: string; onClick: () => unknown }) {
  return (
    <button
      role="menuitem"
      class="insert-item"
      onClick={() => {
        close();
        void onClick();
      }}
    >
      <Icon node={icon} />
      <span class="insert-label">{label}</span>
      {keys && <span class="insert-hint">{formatKeys(keys, mac)}</span>}
    </button>
  );
}

export function ContextMenu() {
  const current = contextMenu.value;
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!current) return;
    const away = (event: MouseEvent) => !box.current?.contains(event.target as Node) && close();
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      close();
    };
    addEventListener("mousedown", away, true);
    addEventListener("keydown", key, true);
    current.element.ownerDocument.addEventListener("mousedown", close, true);
    current.element.ownerDocument.addEventListener("keydown", key, true);
    return () => {
      current.element.ownerDocument.removeEventListener("keydown", key, true);
      removeEventListener("mousedown", away, true);
      removeEventListener("keydown", key, true);
      current.element.ownerDocument.removeEventListener("mousedown", close, true);
    };
  }, [current]);
  if (!current?.element.isConnected) return null;
  const { element } = current;
  const fixed = isFixed(element);
  const type = nodeType(element);
  const parent = parentTarget(element);
  const align = canAlign(element) ? currentAlign(element) : undefined;
  const inFlow = type !== "raw" && isFlow(locatedParent(element));
  const left = Math.max(8, Math.min(current.x, innerWidth - 236));
  const top = Math.max(8, Math.min(current.y, innerHeight - 340));
  return (
    <div class="insert-menu context-menu" ref={box} style={{ left: `${left}px`, top: `${top}px` }} role="menu" aria-label={`${labelOf(element)} actions`}>
      <div class="context-title">{labelOf(element)}</div>
      {!fixed && <Item icon={Move} label="Move to…" keys="M" onClick={() => startPick(element)} />}
      {!fixed && <Item icon={ArrowUp} label="Move up" keys="Alt+↑" onClick={() => moveBlock(-1, element)} />}
      {!fixed && <Item icon={ArrowDown} label="Move down" keys="Alt+↓" onClick={() => moveBlock(1, element)} />}
      {!fixed && <Item icon={Copy} label="Duplicate" keys="D" onClick={() => duplicateBlock(element)} />}
      {inFlow && (
        <Item
          icon={Plus}
          label="Insert below…"
          keys="I"
          onClick={() => (menu.value = { slot: slotOf(element, "bottom")!, kind: "flow", x: current.x, y: current.y, view: "list" })}
        />
      )}
      {type === "grid" && <Item icon={Grid3x3} label="Grid size…" onClick={() => (picker.value = { grid: element, x: current.x, y: current.y })} />}
      {parent && <Item icon={CornerLeftUp} label={`Select ${labelOf(parent)}`} keys="Esc" onClick={() => select(parent)} />}
      {align !== undefined && (
        <div class="context-row">
          {aligns.map((each) => (
            <button
              class={`act ${align === each ? "on" : ""}`}
              title={`Align ${each}`}
              aria-label={`Align ${each}`}
              aria-pressed={align === each}
              onClick={() => {
                close();
                void alignBlock(each, element);
              }}
            >
              <Icon node={alignIcons[each]} size={15} />
            </button>
          ))}
        </div>
      )}
      {!fixed && <div class="context-sep" />}
      {!fixed && <Item icon={Trash2} label="Delete" keys="Del" onClick={() => removeBlock(element)} />}
    </div>
  );
}

export function PickBanner() {
  const source = picking.value;
  useLayoutEffect(() => {
    if (!source) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stopPick();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [source]);
  if (!source) return null;
  return (
    <div class="pick-banner" role="status">
      <Icon node={Move} size={14} />
      <span>Click where the {labelOf(source)} should go</span>
      <button onClick={stopPick}>Cancel</button>
    </div>
  );
}
