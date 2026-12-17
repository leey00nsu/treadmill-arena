import type { ArenaView } from "./camera";
import type { Rect } from "./labels";
import type { RenderedFrame } from "./scene";
import type { SeatProjection } from "./spectators";
import { audienceSeatOrder, audienceSeats, createAudienceStore, seatAudience, type AudiencePlacement } from "./audience";

// The front camera looks along +Z. Its screen left is world +X.
const front = [11, 11, 11];
const sides = [6, 6, 6];
export const tierRise = 1.8;
export const marqueePanel = { width: 21.6, height: 2.85, y: 9.61, z: 11.6 };
export const seats = audienceSeats(front, sides).map(({ section, row, column }) => {
  const side = section === "left" ? 1 : section === "right" ? -1 : 0;
  const pitch = side ? 1.8 : 1.24;
  const depth = side ? 1.6 : 1.45;
  const size = side ? 1.14 : 1.28;
  const eye = (side ? 3 : 3.5) + row * tierRise;
  return {
    section, row, column, side, pitch, depth, size,
    x: side ? side * (6.35 + row * depth) : (front[row] / 2 - 0.5 - column) * pitch,
    y: eye - size / 2,
    z: side ? 3.75 - column * pitch : 7.9 + row * depth,
  };
});

const priority = audienceSeatOrder(seats);

export function roundView(view: ArenaView): ArenaView {
  return view.mode === "seat" || (view.mode === "winner" && view.returnToSeat)
    ? { mode: "seat" } : { mode: "front" };
}

// Keep the previous placement across stage changes, even when no canvas is mounted.
export function createSeatedAudience() {
  const store = createAudienceStore();
  let placement: AudiencePlacement | undefined;
  store.subscribe(() => {
    const state = store.getSnapshot();
    placement = state ? seatAudience(state.members, state.selfKey, priority, placement) : undefined;
  });
  function getSelfSeat() {
    const key = store.getSnapshot()?.selfKey;
    if (!key || !placement) return;
    const index = placement.seats.findIndex(member => member?.key === key);
    return seats[index];
  }
  function getSection(key: string) {
    const index = placement?.seats.findIndex(member => member?.key === key) ?? -1;
    return seats[index]?.section ?? placement?.waiting.get(key) ?? "front";
  }
  return { ...store, getPlacement: () => placement, getSelfSeat, getSection };
}

export type SeatedAudience = ReturnType<typeof createSeatedAudience>;

// The seat hit target and the space kept clear for the local spectator use the same projection.
export function seatPosition(point: SeatProjection, { width, height, view, rear, marqueeBounds }: RenderedFrame, banner?: Rect) {
  const size = point.edge ? 36 : Math.round(point.size);
  let x = Math.round(point.x), y = Math.round(point.y);
  if (point.edge) {
    x = Math.max(32, Math.min(width - 32, x));
    y = Math.max(15, Math.min(height - 52, y - size / 2));
    // A clipped upper tier can put the local arrow over the ad on narrow screens.
    if (marqueeBounds && x + 32 > marqueeBounds.left && x - 32 < marqueeBounds.right) {
      y = Math.max(y, Math.ceil(marqueeBounds.bottom) + 15);
    }
    // The 48px strip above the belt is free; the corners contain clickable seats.
    if (view.mode === "top" && point.y < 1) {
      x = Math.round(width / 2);
      y = 6;
    }
    // The winner camera can project the offscreen indicator onto the trophy.
    // Slide it along the same edge, keeping the arrow and hit target together.
    if (view.mode === "winner" && banner && y < banner.bottom && y + size > banner.top &&
        x + 32 > banner.left && x - 32 < banner.right) {
      const side = x < width / 2 ? banner.left - 32 : banner.right + 32;
      if (side >= 32 && side <= width - 32) x = Math.round(side);
      else y = Math.min(height - 52, Math.ceil(banner.bottom + 15));
    }
    if (rear && x < rear.bounds.right + 32 && y + size + 8 > rear.bounds.top) y = rear.bounds.top - size - 12;
  }
  return { x, y, size };
}
