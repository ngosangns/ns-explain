// Puts a floating box beside a spot of the viewport. Floating UI flips and shifts it to stay on screen.
import { computePosition, flip, offset, shift } from "../vendor/ui-libs.js";
import type { Placement } from "@floating-ui/dom";

interface Spot { x: number; y: number; width?: number; height?: number }

interface PlaceOptions {
  /** A box in the top layer (dialog, popover) is placed fixed; on the page it scrolls with the text. */
  fixed: boolean;
  placement: Placement;
  gap: number;
  /** Shift along the side the box opens to. */
  along?: number;
}

export async function place(node: HTMLElement, spot: Spot, o: PlaceOptions): Promise<void> {
  const strategy = o.fixed ? "fixed" : "absolute";
  node.style.position = strategy;
  const rect = new DOMRect(spot.x, spot.y, spot.width ?? 0, spot.height ?? 0);
  const { x, y } = await computePosition({ getBoundingClientRect: () => rect }, node, {
    strategy,
    placement: o.placement,
    middleware: [
      offset({ mainAxis: o.gap, crossAxis: o.along ?? 0 }),
      flip({ padding: 8 }),
      // crossAxis: a box taller than the room on either side still stays inside the screen.
      shift({ padding: 8, crossAxis: true }),
    ],
  });
  node.style.left = `${Math.round(x)}px`;
  node.style.top = `${Math.round(y)}px`;
}
