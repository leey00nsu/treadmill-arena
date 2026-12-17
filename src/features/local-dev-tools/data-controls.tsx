import { useState } from "react";
import type { EditAction } from "@/shared/local-dev/access";
import type { DataEdit } from "@/shared/local-dev/data";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { EditorState } from "./editor.server";
import { choices, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function DataControls({ editor, nickname, busy, change }: {
  editor: EditorState; nickname: string; busy: boolean; change: (command: EditAction) => void;
}) {
  const { goals, shop, wins, losses, streak, results, today } = editor.data;
  const [selected, setSelected] = useState("weekly");
  const [value, setValue] = useState("");
  const [itemId, setItem] = useState("");
  const [win, setWin] = useState("4");
  const [loss, setLoss] = useState("0");
  const [last, setLast] = useState<"win" | "loss">("win");
  const goal = goals.find(g => g.id === selected)!;
  const item = shop.find(i => i.id === itemId) ?? shop[0];
  const removable = item?.source === "구매 준비" || item?.source === "무료 지급";
  const valid = [win, loss].every(n => /^\d+$/.test(n) && +n <= 100);
  const send = (edit: DataEdit) => change({ action: "data", scope: editor.scope, ...edit });
  const record = (wins: number, losses: number) => send({ mode: "record", wins, losses, last });
  return <>
    <div className={styles.group}>
      <strong>{nickname} · 오늘 출석 {today ? "수령" : "미수령"}</strong>
      <nav className={styles.links} aria-label="준비 데이터 확인">
        <a href="/me/achievements">내 업적</a><a href="/shop">상점</a><a href="/rankings">랭킹</a>
      </nav>
    </div>
    <div className={styles.group}>
      <PanelSelect wide label="준비할 업적" value={selected} onChange={id => { setSelected(id); setValue(""); }}
        options={goals.map(g => ({ value: g.id, label: g.name,
          badge: g.enabled ? "달성" : g.current !== null ? `${g.current}/${g.target}` : undefined,
        }))} />
      {!goal.enabled && goal.current !== null && <>
        <PanelInput label="업적 진행도" type="number" value={value} min={0} max={goal.target - 1}
          placeholder={String(goal.current)} onChange={e => setValue(e.target.value)} />
        <PixelButton variant="default" size="sm" disabled={busy || !/^\d+$/.test(value) || +value >= goal.target}
          onClick={() => send({ mode: "progress", goal: goal.id, value: +value })}>진행도 설정</PixelButton>
        <PixelButton size="sm" disabled={busy}
          onClick={() => send({ mode: "progress", goal: goal.id, value: goal.target - 1 })}>달성 직전</PixelButton>
      </>}
      <PixelButton size="sm" disabled={busy} onClick={() => send({ mode: goal.enabled ? "revoke" : "grant", goal: goal.id })}>
        {goal.enabled ? "업적 회수" : "업적 지급"}
      </PixelButton>
      <span>회수해도 최초 달성일과 보상은 유지됩니다.</span>
    </div>
    {item && <div className={styles.group}>
      <PanelSelect wide label="상점 상품" value={item.id} onChange={setItem}
        options={shop.map(i => ({ value: i.id, label: i.name, badge: i.source }))} />
      <PixelButton variant="default" size="sm" disabled={busy || (!removable && item.source !== "미보유")}
        onClick={() => send({ mode: removable ? "remove" : "purchase", itemId: item.id })}>
        {removable ? "준비 상품 회수" : "구매 상태 준비"}
      </PixelButton>
      <span>포인트 차감 없이 보유합니다. 실제 구매는 상점에서 진행하세요.</span>
    </div>}
    <div className={styles.group}>
      <strong>합계 {wins}승 {losses}패 · {Math.abs(streak)}{streak < 0 ? "연패" : "연승"}</strong>
      <span>준비 {results ? `${results.split("W").length - 1}승 ${results.split("L").length - 1}패` : "없음"}</span>
      <PanelInput label="승" type="number" min={0} max={100} value={win} onChange={e => setWin(e.target.value)} />
      <PanelInput label="패" type="number" min={0} max={100} value={loss} onChange={e => setLoss(e.target.value)} />
      <PanelSelect label="준비 순서" value={last} onChange={setLast}
        options={choices({ win: "연패 후 연승", loss: "연승 후 연패" })} />
      <PixelButton variant="default" size="sm" disabled={busy || !valid} onClick={() => record(+win, +loss)}>전적 준비</PixelButton>
      <PixelButton size="sm" disabled={busy || !results} onClick={() => record(0, 0)}>준비 전적 제거</PixelButton>
      <span>실제 전적 뒤에 준비 기록을 붙입니다. 적중률 랭킹은 승패 합계 10건부터 표시됩니다.</span>
    </div>
  </>;
}
