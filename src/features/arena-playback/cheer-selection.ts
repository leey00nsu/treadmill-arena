// undefined는 계정 조회 중, null은 비로그인이다. 조회 중 직접 고른 대상은 첫 응답에 귀속한다.
export type CheerChoice = {
  raceId: string;
  scope: string | null | undefined;
} & (
  | { kind: "bet" | "manual"; racerId: string }
  | { kind: "lost"; racerId: null }
);

export type CheerSelection = [CheerChoice | null, (choice: CheerChoice | null) => void];

export function nextCheerChoice(
  previous: CheerChoice | null, raceId: string, scope: CheerChoice["scope"],
  betId: string | undefined, out: ReadonlySet<string>,
): CheerChoice | null {
  let choice = previous?.raceId === raceId ? previous : null;
  if (choice && scope !== undefined && choice.scope !== scope) {
    choice = choice.scope === undefined ? { ...choice, scope } : null;
  }
  if (choice?.racerId && out.has(choice.racerId)) {
    return { raceId, scope: choice.scope, kind: "lost", racerId: null };
  }
  if (choice?.kind === "manual" || choice?.kind === "lost" || scope === undefined) return choice;
  if (!scope || !betId || out.has(betId)) return null;
  return choice?.racerId === betId ? choice : { raceId, scope, kind: "bet", racerId: betId };
}
