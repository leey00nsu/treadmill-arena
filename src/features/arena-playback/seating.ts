import type { Rect } from "./labels";
import type { RenderedFrame } from "./scene";
import type { SeatProjection } from "./spectators";
import { audienceSeatOrder, audienceSeats, createAudienceStore, seatAudience, type AudiencePlacement } from "./audience";

// The front camera looks along +Z. Its screen left is world +X.
const front = [11, 11];
const sides = [6, 6];
export const seats = audienceSeats(front, sides).map(({ section, row, column }) => {
  const side = section === "left" ? 1 : section === "right" ? -1 : 0;
  const pitch = side ? 2 : 1.26;
  return {
    section, row, column, side, pitch,
    x: side ? side * (7.1 + row * 1.6) : (front[row] / 2 - 0.5 - column) * pitch,
    y: (side ? -0.42 : 0.85) + row * 1.38,
    z: side ? 6.75 - column * pitch : 8.95 + row * 1.45,
    size: side ? 1.14 : 1.28,
  };
});

const priority = audienceSeatOrder(seats);

// Keep the previous placement across stage changes, even when no canvas is mounted.
export function createSeatedAudience() {
  const store = createAudienceStore();
  let placement: AudiencePlacement | undefined;
  store.subscribe(() => {
    const state = store.getSnapshot();
    placement = state ? seatAudience(state.members, state.selfKey, priority, placement) : undefined;
  });
  function getSection(key: string) {
    const index = placement?.seats.findIndex(member => member?.key === key) ?? -1;
    return seats[index]?.section ?? placement?.waiting.get(key) ?? "front";
  }
  return { ...store, getPlacement: () => placement, getSection };
}

export type SeatedAudience = ReturnType<typeof createSeatedAudience>;

// The seat hit target and the space kept clear for the local spectator use the same projection.
export function seatPosition(point: SeatProjection, { width, height, view, rear }: RenderedFrame, banner?: Rect) {
  const size = point.edge ? 36 : Math.round(point.size);
  let x = Math.round(point.x), y = Math.round(point.y);
  if (point.edge) {
    x = Math.max(32, Math.min(width - 32, x));
    y = Math.max(15, Math.min(height - 52, y - size / 2));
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
