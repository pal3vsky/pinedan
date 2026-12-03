import "./structure.css";
import { useEffect, useRef, useState } from "preact/hooks";
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Copy, CornerLeftUp, Grid3x3, Move, Plus, Trash2, X, type IconNode } from "lucide";
import type { Align } from "../../kit/templates.ts";
import { runCommand } from "../commands.ts";
import { formatKeys } from "../keymap.ts";
import { editingText, select } from "../selection.ts";
import { Icon } from "../shell/icon.tsx";
import { mac } from "../shell/palette.tsx";
import { aligns, canAlign, currentAlign, currentSpacing, spacings } from "../layout/align.ts";
import { headerHeight } from "../layout/header.ts";
import { GridPicker } from "../layout/picker.tsx";
import {
  alignBlock,
  duplicateBlock,
  gridShape,
  insertAt,
  labelOf,
  moveBlock,
  parentTarget,
  removeBlock,
  resizeGrid,
  setHeaderHeight,
  spaceBand,
  target,
} from "./actions.ts";
import { ContextMenu, PickBanner } from "./context.tsx";
import { InsertMenu } from "./insert.tsx";
import { idOf, isFixed, isFlow, isKitPage, locatedChildren, locatedParent, nodeType, slotLine, slotOf, type Slot } from "./model.ts";
import { expectSelection, frameDocument, notice, showNotice } from "./ops.ts";
import { snippets } from "./snippets.ts";
import { picking, startPick } from "./pick.ts";
import { dragging, dropLine, editable, hovered, menu, picker, relayout, tick } from "./state.ts";

type Box = { left: number; top: number; width: number; height: number };

type Frame = { left: number; top: number; width: number; height: number; scale: number };

const alignIcons: Record<Align, IconNode> = { left: AlignLeft, center: AlignCenter, right: AlignRight };

function frameOf(document: Document): Frame | null {
  const element = document.defaultView?.frameElement as HTMLIFrameElement | null;
  if (!element) return null;
  const box = element.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height, scale: element.offsetWidth ? box.width / element.offsetWidth : 1 };
}

function boxOf(element: Element, frame: Frame): Box {
  const box = element.getBoundingClientRect();
  return { left: box.left * frame.scale, top: box.top * frame.scale, width: box.width * frame.scale, height: box.height * frame.scale };
}

function px(box: Record<string, number>) {
  return Object.fromEntries(Object.entries(box).map(([key, value]) => [key, `${Math.round(value!)}px`]));
}

function Button({ icon, label, keys, on, onClick }: { icon: IconNode; label: string; keys?: string; on?: boolean; onClick: (event: MouseEvent) => void }) {
  const title = keys ? `${label} (${formatKeys(keys, mac)})` : label;
  return (
    <button class={`act ${on ? "on" : ""}`} title={title} aria-label={label} aria-pressed={on} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      <Icon node={icon} size={15} />
    </button>
  );
}

function barWidth(element: Element): number {
  const type = nodeType(element);
  const buttons = (isFixed(element) ? 1 : 6) + (canAlign(element) ? 3 : 0) + (type === "grid" ? 1 : 0) + (type === "band" ? 3 : 0) + (type !== "raw" && isFlow(locatedParent(element)) ? 1 : 0);
  return 16 + labelOf(element).length * 7 + buttons * 27;
}

type Bar = { left: number; top: number; width: number; right: number | null };

function barPlacement(element: Element, frame: Frame): Bar {
  const box = boxOf(element, frame);
  const width = barWidth(element);
  const top = box.top - 38 >= 0 ? box.top - 38 : box.top + box.height + 38 <= frame.height ? box.top + box.height + 6 : Math.max(0, box.top) + 4;
  const right = Math.min(frame.width - 4, box.left + box.width);
  return { left: Math.max(4, right - width), top, width, right: right - width >= 4 ? frame.width - right : null };
}

function underBar(bar: Bar | null, gap: Gap): boolean {
  return !!bar && gap.x > bar.left - 12 && gap.x < bar.left + bar.width + 12 && gap.y > bar.top - 12 && gap.y < bar.top + 44;
}

function ActionBar({ element, bar }: { element: HTMLElement; bar: Bar }) {
  const kit = nodeType(element) !== "raw";
  const grid = nodeType(element) === "grid";
  const band = nodeType(element) === "band";
  const align = canAlign(element) ? currentAlign(element) : undefined;
  const spacing = band ? currentSpacing(element) : undefined;
  const parent = parentTarget(element);
  const fixed = isFixed(element);
  const inFlow = isFlow(locatedParent(element));
  return (
    <div class="actionbar" style={px(bar.right === null ? { left: bar.left, top: bar.top } : { right: bar.right, top: bar.top })} role="toolbar" aria-label="Block actions">
      <span class="act-label">{labelOf(element)}</span>
      {parent && <Button icon={CornerLeftUp} label="Select parent" keys="Esc" onClick={() => select(parent)} />}
      {!fixed && <Button icon={Move} label="Move to…" keys="M" onClick={() => startPick(element)} />}
      {!fixed && <Button icon={ArrowUp} label="Move up" keys="Alt+↑" onClick={() => moveBlock(-1, element)} />}
      {!fixed && <Button icon={ArrowDown} label="Move down" keys="Alt+↓" onClick={() => moveBlock(1, element)} />}
      {!fixed && <Button icon={Copy} label="Duplicate" keys="D" onClick={() => duplicateBlock(element)} />}
      {!fixed && <Button icon={Trash2} label="Delete" keys="Del" onClick={() => removeBlock(element)} />}
      {align !== undefined && !(fixed && !parent) && <span class="act-sep" />}
      {align !== undefined && aligns.map((each) => <Button icon={alignIcons[each]} label={`Align ${each}`} on={align === each} onClick={() => alignBlock(each, element)} />)}
      {grid && <span class="act-sep" />}
      {grid && (
        <Button
          icon={Grid3x3}
          label="Grid size"
          on={picker.value?.grid === element}
          onClick={(event) => {
            const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
            picker.value = picker.peek()?.grid === element ? null : { grid: element, x: button.left, y: button.bottom };
          }}
        />
      )}
      {band && <span class="act-sep" />}
      {band &&
        spacings.map((each) => (
          <button
            class={`act text ${spacing === each.value ? "on" : ""}`}
            title={`${each.title} spacing`}
            aria-label={`${each.title} spacing`}
            aria-pressed={spacing === each.value}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => spaceBand(each.value, element)}
          >
            {each.label}
          </button>
        ))}
      {kit && inFlow && <span class="act-sep" />}
      {kit && inFlow && (
        <Button
          icon={Plus}
          label="Insert below"
          keys="I"
          onClick={(event) => {
            const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
            menu.value = { slot: slotOf(element, "bottom")!, kind: "flow", x: button.left + button.width / 2, y: button.bottom, view: "list" };
          }}
        />
      )}
    </div>
  );
}

type Gap = { key: string; slot: Slot; x: number; y: number; width: number; left: number; kind: "flow" | "section" };

function gapFor(slot: Slot, frame: Frame, kind: Gap["kind"]): Gap {
  const line = slotLine(slot);
  return {
    key: `${kind}:${idOf(slot.parent)}:${slot.index}`,
    slot,
    x: (line.left + line.width / 2) * frame.scale,
    y: line.y * frame.scale,
    width: line.width * frame.scale,
    left: line.left * frame.scale,
    kind,
  };
}

function gaps(document: Document, frame: Frame, focus: (HTMLElement | null)[]): Gap[] {
  const found = new Map<string, Gap>();
  const add = (gap: Gap) => found.set(gap.key, gap);
  for (const element of focus) {
    if (!element || nodeType(element) === "raw") continue;
    const parent = locatedParent(element);
    if (isFlow(parent)) for (const edge of ["top", "bottom"] as const) add(gapFor(slotOf(element, edge)!, frame, "flow"));
    const section = element.closest("main > [data-block=band]");
    if (section) for (const edge of ["top", "bottom"] as const) add(gapFor(slotOf(section, edge)!, frame, "section"));
    const main = document.querySelector("main[data-pd]");
    const role = element.closest("[data-block=band][data-role]")?.getAttribute("data-role");
    if (main && role) add(gapFor({ parent: main, index: role === "header" ? 0 : locatedChildren(main).length }, frame, "section"));
  }
  for (const flow of document.querySelectorAll("[data-inner], [data-block=cell]")) {
    if (!locatedChildren(flow).length && flow.hasAttribute("data-pd")) add(gapFor({ parent: flow, index: 0 }, frame, "flow"));
  }
  const main = document.querySelector("main[data-pd]");
  if (main && !main.querySelector("[data-block=band]")) add(gapFor({ parent: main, index: locatedChildren(main).length }, frame, "section"));
  return [...found.values()].filter((gap) => gap.y > -10 && gap.y < frame.height + 10);
}

function GapButton({ gap }: { gap: Gap }) {
  const open = (event: MouseEvent) => {
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (gap.kind === "section") void insertAt(gap.slot, snippets.section(), "section");
    else menu.value = { slot: gap.slot, kind: "flow", x: button.left + button.width / 2, y: button.bottom, view: "list" };
  };
  const active = menu.value && menu.value.slot.parent === gap.slot.parent && menu.value.slot.index === gap.slot.index;
  return (
    <div class={`gap ${gap.kind} ${active ? "active" : ""}`} style={px({ left: gap.left, top: gap.y, width: gap.width })}>
      <span class="gap-line" />
      <button
        class="gap-add"
        data-slot={`${idOf(gap.slot.parent)}:${gap.slot.index}`}
        style={px({ left: gap.kind === "section" ? 12 : gap.x - gap.left })}
        title={gap.kind === "section" ? "Add a section here" : "Insert here"}
        aria-label={gap.kind === "section" ? "Add section" : "Insert block"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={open}
      >
        <Icon node={Plus} size={gap.kind === "section" ? 13 : 12} />
        {gap.kind === "section" && <span>Section</span>}
      </button>
    </div>
  );
}

function HeaderHandle({ header, frame }: { header: HTMLElement; frame: Frame }) {
  const [live, setLive] = useState<number | null>(null);
  const drag = useRef<{ y: number; start: number } | null>(null);
  const box = boxOf(header, frame);
  const finish = () => {
    const height = live;
    drag.current = null;
    dragging.value = false;
    setLive(null);
    if (height !== null) void setHeaderHeight(header, height);
  };
  return (
    <div class={`header-handle ${live !== null ? "live" : ""}`} style={px({ left: box.left, top: box.top + box.height - 6, width: box.width })}>
      <button
        class="header-grip"
        title="Drag to resize the header, double-click to reset"
        aria-label="Header height"
        style={px({ left: box.width / 2 - 24 })}
        onPointerDown={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
          drag.current = { y: event.clientY, start: header.getBoundingClientRect().height };
          dragging.value = true;
          setLive(Math.round(drag.current.start));
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const height = headerHeight(drag.current.start, event.clientY - drag.current.y, frame.scale);
          header.style.setProperty("--band-h", `${height}px`);
          setLive(height);
          relayout();
        }}
        onPointerUp={finish}
        onDblClick={() => void setHeaderHeight(header, null)}
      />
      {live !== null && <span class="header-size">{live}px</span>}
      {live !== null && <div class="drag-shield" />}
    </div>
  );
}

function ResizePicker() {
  const current = picker.value;
  if (!current?.grid.isConnected) return null;
  const left = Math.max(8, Math.min(current.x - 8, innerWidth - 160));
  return (
    <div class="insert-menu resize" style={px({ left, top: current.y + 6 })}>
      <GridPicker
        current={gridShape(current.grid)}
        onPick={(size) => {
          picker.value = null;
          void resizeGrid(current.grid, size);
        }}
      />
    </div>
  );
}

function Notice() {
  const current = notice.value;
  if (!current) return null;
  return (
    <div class="notice" role="status">
      <span>{current.text}</span>
      <button
        class="notice-undo"
        onClick={() => {
          showNotice(null);
          expectSelection(current.path);
          runCommand("history.undo");
        }}
      >
        Undo
      </button>
      <button class="notice-close" aria-label="Dismiss" onClick={() => showNotice(null)}>
        <Icon node={X} size={14} />
      </button>
    </div>
  );
}

export function StructureOverlay({ enabled }: { enabled: boolean }) {
  tick.value;
  useEffect(() => {
    editable.value = enabled;
  }, [enabled]);
  const busy = dragging.value || !!picking.value;
  const document = frameDocument.value;
  const element = target.value;
  const frame = document && frameOf(document);
  const kit = !!document && isKitPage(document);
  const line = dropLine.value;
  const header = kit ? document!.querySelector<HTMLElement>("header[data-block=band][data-role=header]") : null;
  const bar = frame && element?.isConnected && !busy && !editingText.value ? barPlacement(element, frame) : null;
  return (
    <>
      {enabled && frame && (
        <div class="structure-layer" style={px(frame)}>
          {kit && !busy && gaps(document!, frame, [hovered.value, element])
              .filter((gap) => !underBar(bar, gap))
              .map((gap) => <GapButton key={gap.key} gap={gap} />)}
          {header && <HeaderHandle header={header} frame={frame} />}
          {bar && <ActionBar element={element!} bar={bar} />}
          {line && <div class="drop-line" style={px({ left: line.left * frame.scale, top: line.y * frame.scale - 1, width: line.width * frame.scale })} />}
        </div>
      )}
      {enabled && <InsertMenu />}
      {enabled && <ResizePicker />}
      {enabled && <ContextMenu />}
      {enabled && <PickBanner />}
      <Notice />
    </>
  );
}
