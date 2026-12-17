import type { CollectionItem } from "@/entities/collection/types";
import { MAX_POINTS } from "@/entities/wallet/limits";
import type { EditAction } from "@/shared/local-dev/access";

export class EditError extends Error {}

export function pointDelta({ points, reservedPayout }: { points: number; reservedPayout: number },
  { mode, amount }: Pick<Extract<EditAction, { action: "points" }>, "mode" | "amount">) {
  if (!Number.isSafeInteger(amount) || amount < (mode === "set" ? 0 : 1) || amount > MAX_POINTS) {
    throw new EditError("포인트 범위를 확인하세요.");
  }
  const delta = mode === "set" ? amount - points : mode === "credit" ? amount : -amount;
  if (points + delta < 0) throw new EditError("잔액이 부족합니다.");
  if (points + delta > MAX_POINTS - reservedPayout) throw new EditError("지급 예약을 포함한 잔액 한도를 초과합니다.");
  return delta;
}

export function equipmentChoices(catalog: readonly CollectionItem[], owned: string[], now: Date) {
  const available = new Set(owned);
  return catalog.flatMap(({ id, name, kind, ...item }) => {
    const grant = !available.has(id);
    if (grant && (item.source !== "shop" || (item.endsAt !== null && !(now.getTime() < Date.parse(item.endsAt))))) return [];
    return [{ id, name, kind, grant }];
  });
}
