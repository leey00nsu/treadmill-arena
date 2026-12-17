import type { EffectFrame } from "@/shared/ui/pixel/effect-timeline";
import type { RenderedFrame } from "./scene";

export type Rect = { left: number; top: number; right: number; bottom: number };

// Share the painted banner and its text-shadow clearance across all overlays.
export function bannerBox(screen: Element | null | undefined): Rect | undefined {
  const banner = screen?.querySelector("[data-arena-banner]");
  if (!screen || !banner) return;
  const origin = screen.getBoundingClientRect();
  const box = banner.getBoundingClientRect();
  return { left: box.left - origin.left - 6, top: box.top - origin.top - 6,
    right: box.right - origin.left + 6, bottom: box.bottom - origin.top + 9 };
}

export function labelBox(point: NonNullable<RenderedFrame["labels"][number]>, bounds: Rect) {
  const sx = (bounds.right - bounds.left) / 100;
  const sy = (bounds.bottom - bounds.top) / 100;
  return {
    left: bounds.left + point.left * sx, right: bounds.left + point.right * sx,
    top: bounds.top + point.y * sy, bottom: bounds.top + point.bottom * sy,
  };
}

// Measure only when the viewport, font or tags resize. Transforms never
// participate in layout, so a frame doesn't need synchronous geometry reads.
export function nameplates(root: HTMLElement) {
  const tags = Array.from(root.querySelectorAll("span"));
  let width = 0;
  let height = 0;
  let sizes: { w: number; h: number }[] = [];
  function measure() {
    width = root.clientWidth;
    height = root.clientHeight;
    sizes = tags.map(tag => ({ w: tag.offsetWidth, h: tag.offsetHeight }));
  }
  const observer = new ResizeObserver(measure);
  observer.observe(root);
  tags.forEach(tag => observer.observe(tag));

  function draw({ labels, view, rear }: RenderedFrame, effect?: EffectFrame, bubbles: readonly Rect[] = [], seats: readonly Rect[] = []) {
    // A cache hit can reach RAF before the first resize notification.
    if (!width || !height) measure();
    if (!width || !height) return;
    const hide = effect?.kind === "countdown" || view.mode === "winner";
    if (hide) {
      tags.forEach(tag => { tag.parentElement!.style.visibility = "hidden"; });
      return;
    }
    const screen = { left: 0, top: 0, right: width, bottom: height };
    const main: Rect[] = rear ? [rear.bounds, ...bubbles] : [...bubbles];
    main.push(...seats);
    const inset: Rect[] = rear ? [...bubbles] : [];
    if (effect?.kind === "knockout") {
      main.push({ left: 0, top: 0, right: width, bottom: 52 + 20 * Math.floor(effect.players.length / 3) });
    }
    // One container per racer. Never reserve or draw the occluded front
    // projection when the same frame shows its fall in the inset.
    const boxes = labels.map((point, i) => {
      const landing = rear?.labels[i];
      if (rear && landing) {
        const rect = labelBox(landing, rear.bounds);
        inset.push(rect);
        return rect;
      }
      if (!point) return;
      const rect = labelBox(point, screen);
      main.push(rect);
      return rect;
    });

    tags.forEach((tag, i) => {
      const box = boxes[i];
      const container = tag.parentElement!;
      if (!box || (view.mode === "follow" && view.lane !== i)) {
        container.style.visibility = "hidden";
        return;
      }
      const landing = rear?.labels[i];
      const bounds = landing ? rear.bounds : screen;
      const occupied = landing ? inset : main;
      const { w, h } = sizes[i];
      const x = (box.left + box.right) / 2;
      const y = (box.top + box.bottom) / 2;
      // Try short stems on all four sides first. Aim longer stems out
      // towards the nearest side of the screen when lanes bunch up.
      const side = x < (bounds.left + bounds.right) / 2 ? -1 : 1;
      const dx = (box.right - box.left + w) / 2 + 9;
      const dy = (box.bottom - box.top + h) / 2 + 9;
      let fallback: [number, number] | undefined;
      const place = (offsetX: number, offsetY: number, allowBlocked = false) => {
        const left = Math.round(Math.min(bounds.right - w - 4, Math.max(bounds.left + 4, x + offsetX - w / 2)));
        const top = Math.round(Math.min(bounds.bottom - h - 4, Math.max(bounds.top + 4, y + offsetY - h / 2)));
        if (occupied.some(b => left < b.right + 7 && left + w > b.left - 7 &&
          top < b.bottom + 6 && top + h > b.top - 6)) return false;
        const sx = left + w / 2;
        const sy = top + h / 2;
        const tx = x - sx;
        const ty = y - sy;
        const edge = Math.min((box.right - x) / Math.abs(tx), (box.bottom - y) / Math.abs(ty));
        // Prefer a clear segment from the tag to the edge of the model.
        // In a pile-up, keep the name and stop the stem at the obstruction.
        let end = 1 - edge;
        for (const obstacle of occupied) {
          if (obstacle === box) continue;
          const x1 = (obstacle.left - sx) / (tx || 1e-6);
          const x2 = (obstacle.right - sx) / (tx || 1e-6);
          const y1 = (obstacle.top - sy) / (ty || 1e-6);
          const y2 = (obstacle.bottom - sy) / (ty || 1e-6);
          const enter = Math.max(Math.min(x1, x2), Math.min(y1, y2));
          if (enter > 0 && enter < Math.min(end, Math.max(x1, x2), Math.max(y1, y2))) {
            if (!allowBlocked) {
              fallback ??= [offsetX, offsetY];
              return false;
            }
            end = enter;
          }
        }
        occupied.push({ left, top, right: left + w, bottom: top + h });
        container.style.visibility = "visible";
        tag.style.transform = `translate(${left}px,${top}px)`;
        const stem = tag.previousElementSibling as HTMLElement;
        const length = Math.hypot(tx, ty) * end;
        stem.style.transform = `translate(${sx}px,${sy}px) rotate(${Math.atan2(ty, tx)}rad) scaleX(${length})`;
        return true;
      };
      for (let row = 0; row < 5; row++) {
        const gap = dy + row * (h + 7);
        if (place(0, -gap) || place(0, gap)) return;
        if (row === 0 && (place(side * dx, 0) || place(-side * dx, 0))) return;
        if (row < 2 && (place(side * (dx + w), row * h) || place(-side * (dx + w), row * h))) return;
        for (const shift of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
          if (place(side * w * shift, -gap) || place(side * w * shift, gap)) return;
        }
      }
      if (fallback && place(...fallback, true)) return;
      container.style.visibility = "hidden";
    });
  }
  function banner(marquee?: Rect) {
    // Move the knockout cue below the sign before measuring its occupied area.
    const screen = root.parentElement;
    screen?.style.setProperty("--arena-sign-bottom", Math.ceil(marquee?.bottom ?? 0) + "px");
    return bannerBox(screen);
  }
  return { draw, banner, dispose: () => observer.disconnect() };
}
