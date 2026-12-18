import type { QueryClient } from "@tanstack/react-query";
import { readQuery } from "@/shared/lib/query/client";
import type { CollectionItem } from "../../entities/collection/types";
import type { AudienceMember } from "../../shared/audience";
import type { CheerEvent } from "../../shared/cheers";
import { isPublicNickname } from "../../shared/nickname/policy";

export type SeatPointer = { key: string; pointerType: string };
export type SeatTitle = { key: string; nickname: string; title?: CollectionItem };

// Share only concurrent lookups. A return to the same seat must read again.
// Recheck a stationary pointer too: a default helmet can become a guest without a roster change.
export function watchSeatName(client: QueryClient, key: string, publish: (name: string | null) => void) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  async function read() {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]);
    let nickname: string | null = null;
    try {
      const endpoint = "/api/races/audience";
      nickname = await readQuery(client, { area: "public", endpoint, params: { key } }, signal, async transport => {
        const response = await fetch(endpoint + "?key=" + encodeURIComponent(key), {
          cache: "no-store", credentials: "omit", redirect: "error", signal: transport,
        });
        if (response.status !== 200) return null;
        const data = await response.json();
        return isPublicNickname(data?.nickname) ? data.nickname : null;
      });
    } catch {
      // Never fall back to a previous name or to account metadata.
    }
    if (controller.signal.aborted) return;
    publish(signal.aborted ? null : nickname);
    timer = setTimeout(read, 4000);
  }
  void read();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

// Use the live roster, including waiting spectators. The board owns expiry,
// so moving the pointer or changing equipment never starts another timer.
export function audienceTitles(catalog: readonly CollectionItem[], members: readonly AudienceMember[],
  live: readonly Pick<CheerEvent, "senderKey" | "sequence">[], pointer: SeatPointer | null,
  nickname?: string | null) {
  const hovered = pointer?.pointerType === "mouse" ? pointer.key : undefined;
  const bubbles = new Map<number, CollectionItem>();
  let seat: SeatTitle | undefined;
  if (hovered || live.length) {
    const senders = new Map(live.map(item => [item.senderKey, item.sequence]));
    for (const { key, title: id } of members) {
      const sequence = senders.get(key);
      if (sequence === undefined && key !== hovered) continue;
      const title = id ? catalog.find(item => item.kind === "title" && item.id === id) : undefined;
      if (sequence !== undefined) {
        if (title) bubbles.set(sequence, title);
      } else if (nickname) seat = { key, nickname, title };
    }
  }
  return { seat, bubbles };
}

export function seatLabelPosition(x: number, y: number, bottom: number, width: number, height: number,
  measuredWidth: number, measuredHeight: number, self?: { x: number; y: number; size: number }) {
  const w = Math.min(measuredWidth, width - 8);
  const left = Math.max(4, Math.min(width - 4 - w, x - w / 2));
  const above = y - measuredHeight - 5;
  const end = height - 4 - measuredHeight;
  let top = above >= 4 ? above : Math.min(bottom + 5, end);
  if (self && left < self.x + self.size / 2 + 6 && left + w > self.x - self.size / 2 - 6 &&
      top < self.y + self.size + 20 && top + measuredHeight > self.y - 6) {
    const before = Math.min(y, self.y) - measuredHeight - 6;
    const after = Math.max(bottom, self.y + self.size + 16) + 6;
    top = before >= 4 ? before : Math.min(after, end);
  }
  return { left, right: left + w, top, bottom: top + measuredHeight };
}
