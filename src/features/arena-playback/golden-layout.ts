import type { Rect } from "./labels";
import type { SeatProjection } from "./spectators";

// Sizes include the painted border. All coordinates are local CSS pixels.
export type GoldenSize = { width: number; height: number };
export type GoldenTarget = GoldenSize & { point?: SeatProjection };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Keep overlapping free strips: a tall bubble can span both sides of a
// horizontal cut. Drop contained strips before considering the next obstacle.
function subtract(free: Rect[], box: Rect) {
  const next: Rect[] = [];
  for (const r of free) {
    if (box.left >= r.right || box.right <= r.left || box.top >= r.bottom || box.bottom <= r.top) {
      next.push(r);
      continue;
    }
    if (box.left > r.left) next.push({ ...r, right: box.left });
    if (box.right < r.right) next.push({ ...r, left: box.right });
    if (box.top > r.top) next.push({ ...r, bottom: box.top });
    if (box.bottom < r.bottom) next.push({ ...r, top: box.bottom });
  }
  return next.filter((r, i) => !next.some((s, j) => {
    if (i === j || s.left > r.left || s.top > r.top || s.right < r.right || s.bottom < r.bottom) return false;
    // For identical strips keep the first one.
    return j < i || s.left < r.left || s.top < r.top || s.right > r.right || s.bottom > r.bottom;
  }));
}

function candidates(free: Rect[], { point, width: w, height: h }: GoldenTarget, screen: GoldenSize) {
  const edge = !point || !!point.edge;
  const x = point?.x ?? screen.width / 2;
  const y = point?.y ?? 0;
  const left = x - w / 2;
  const top = edge ? y - h / 2 : y - h - 8;
  const options: { rect: Rect; cost: number }[] = [];
  for (const r of free) {
    const right = r.right - w, bottom = r.bottom - h;
    if (right < r.left || bottom < r.top) continue;
    const add = (a: number, b: number) => {
      const l = clamp(a, r.left, right), t = clamp(b, r.top, bottom);
      if (options.some(o => o.rect.left === l && o.rect.top === t)) return;
      const rect = { left: l, top: t, right: l + w, bottom: t + h };
      const coversSeat = !edge && l < x + point.size / 2 && rect.right > x - point.size / 2 &&
        t < y + point.size && rect.bottom > y;
      const inset = edge ? Math.min(l, t, screen.width - rect.right, screen.height - rect.bottom) : 0;
      const cost = Math.abs(l - left) + Math.abs(t - top) + inset * 2 +
        (coversSeat ? screen.width + screen.height : 0);
      options.push({ rect, cost });
    };
    add(left, top);
    if (!edge) {
      add(left, y + point.size + 8);
      add(x - point.size / 2 - w - 8, y + (point.size - h) / 2);
      add(x + point.size / 2 + 8, y + (point.size - h) / 2);
    }
    // A centred first placement can split the only usable strip on mobile.
    for (const a of [r.left, right]) {
      add(a, top);
      add(a, r.top);
      add(a, bottom);
    }
    add(left, r.top);
    add(left, bottom);
  }
  return options.sort((a, b) => a.cost - b.cost);
}

function fits(free: Rect[], { width, height }: GoldenSize) {
  return free.some(r => r.right - r.left >= width && r.bottom - r.top >= height);
}

// Search complete groups so an oversized head cannot block a different section.
function fitGroup(free: Rect[], screen: GoldenSize, targets: readonly GoldenTarget[], index = 0): Rect[] | undefined {
  for (let i = index; i < targets.length; i++) {
    if (!fits(free, targets[i])) return;
  }
  for (const { rect } of candidates(free, targets[index], screen)) {
    if (index === targets.length - 1) return [rect];
    const rest = fitGroup(subtract(free, rect), screen, targets, index + 1);
    if (rest) return [rect, ...rest];
  }
}

// At most three heads, ordered by local preview, first display, then arrival.
// Keep the oldest started bubble if it fits. A preview must be visible even
// when the layer has to switch to its docked row. Otherwise maximize the group.
export function goldenPlacements<T extends GoldenTarget>(screen: GoldenSize, blocked: readonly Rect[],
  targets: readonly T[], first: "self" | "started" | "new", reactionSize?: GoldenSize) {
  if (!targets.length) return [];
  const bounds = { left: 0, top: 0, right: screen.width, bottom: screen.height };
  const available = blocked.reduce(subtract, [bounds]);
  const requireFirst = first === "self" || (first === "started" && fits(available, targets[0]));
  const groups = [targets];
  if (targets.length === 3) {
    groups.push([targets[0], targets[1]], [targets[0], targets[2]]);
    if (!requireFirst) groups.push([targets[1], targets[2]]);
  }
  if (targets.length > 1) {
    for (const target of requireFirst ? [targets[0]] : targets) groups.push([target]);
  }
  for (const group of groups) {
    // Fit the shared free-reaction slot last, wherever the group leaves room.
    const rects = fitGroup(available, screen, reactionSize ? [...group, reactionSize] : group);
    if (rects) return group.map((target, i) => ({ target, rect: rects[i] }));
  }
  return [];
}

export function goldenLayout(screen: GoldenSize, blocked: readonly Rect[], targets: readonly GoldenTarget[]) {
  return goldenPlacements(screen, blocked, targets, "new").map(({ rect }) => rect);
}

export function goldenPointer(rect: Rect, point?: SeatProjection) {
  if (!point || point.edge) return { edge: point?.edge ?? "waiting", angle: point?.angle ?? -Math.PI / 2 };
  const x = point.x, y = point.y + (rect.top >= point.y + point.size ? point.size : 0);
  return {
    edge: null,
    from: { x: clamp(x, rect.left, rect.right), y: clamp(y, rect.top, rect.bottom) },
    to: { x, y },
  };
}
