import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { frameDocument } from "./host.ts";

export type Anchor = { left: number; right: number; top: number; bottom: number };

export function anchorOf(element: Element | null | undefined): Anchor | null {
  if (!element) return null;
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { left, right, top, bottom };
}

export function popoverStyle(anchor: Anchor, align: "left" | "right", width: number, viewport: { width: number; height: number }) {
  const left = align === "left" ? anchor.left : anchor.right - width;
  const clamped = Math.max(8, Math.min(left, viewport.width - width - 8));
  const top = anchor.bottom + 6;
  return { left: `${clamped}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${Math.max(160, viewport.height - top - 12)}px` };
}

export function Popover({
  anchor,
  align = "left",
  width = 320,
  label,
  owner,
  onClose,
  children,
}: {
  anchor: Anchor;
  align?: "left" | "right";
  width?: number;
  label: string;
  owner?: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Element | null;
      if (ref.current?.contains(target as Node)) return;
      if (owner && target?.closest?.(`[data-owner="${owner}"]`)) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || (event.target as Element | null)?.closest?.("[data-own-escape]")) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    const frame = frameDocument();
    for (const target of [document, frame]) {
      target?.addEventListener("mousedown", outside, true);
      target?.addEventListener("keydown", escape, true);
    }
    return () => {
      for (const target of [document, frame]) {
        target?.removeEventListener("mousedown", outside, true);
        target?.removeEventListener("keydown", escape, true);
      }
    };
  }, [onClose, owner]);
  return (
    <div
      class="popover"
      role="dialog"
      aria-label={label}
      ref={ref}
      style={popoverStyle(anchor, align, width, { width: innerWidth, height: innerHeight })}
    >
      {children}
    </div>
  );
}
