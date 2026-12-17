import { useState } from "react";
import { MAX_POINTS } from "@/entities/wallet/limits";
import type { EditAction } from "@/shared/local-dev/access";
import { nicknameError } from "@/shared/nickname/policy";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { EditorState } from "./editor.server";
import { PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

type Controls = {
  editor: EditorState; busy: boolean; change: (command: EditAction) => void;
};

function EquipmentControl({ editor, kind, busy, change }: Controls & { kind: "avatar" | "title" }) {
  const label = kind === "avatar" ? "아바타" : "칭호";
  const current = editor.equipped[kind] ?? "";
  const [selected, setSelected] = useState(current);
  const choices = editor.items.filter(item => item.kind === kind);
  const item = choices.find(item => item.id === selected);
  return <div className={styles.identity} role="group" aria-label={label + " 편집"}>
    <PanelSelect wide label={label} disabled={busy} value={selected} onChange={setSelected} options={[
      ...(kind === "title" ? [{ value: "", label: "칭호 없음" }] : []),
      ...choices.map(item => ({ value: item.id, label: item.name, badge: item.grant ? "미보유" : undefined })),
    ]} />
    <PixelButton variant="default" size="sm" disabled={busy || selected === current || (!!selected && !item)}
      onClick={() => change({ action: "equip", scope: editor.scope, itemId: selected || null })}>
      {item?.grant ? "무료 지급 후 장착" : selected ? "장착" : "해제"}
    </PixelButton>
  </div>;
}

export function OperatorControls({ editor, nickname, busy, change }: Controls & { nickname: string }) {
  const { points, scope } = editor;
  const [value, setValue] = useState("");
  const [name, setName] = useState("");
  const amount = /^\d+$/.test(value) ? Number(value) : NaN;
  const valid = amount >= 0 && amount <= MAX_POINTS;
  const invalid = nicknameError(name);
  return <>
    <div className={styles.group}>
      <strong>{nickname} · {points.toLocaleString("ko-KR")}P</strong>
      <a href="/shop">상점 열기</a>
    </div>
    <div className={styles.group}>
      <div className={styles.quick} role="group" aria-label="잔액 바로 설정">
        <span>잔액 바로 설정</span>
        {[0, 1, 10, 30].map(amount => <PixelButton key={amount} size="sm" disabled={busy}
          onClick={() => change({ action: "points", scope, mode: "set", amount })}>{amount}P</PixelButton>)}
      </div>
      <PanelInput label="포인트 수량" aria-invalid={!!value && !valid} inputMode="numeric" placeholder="포인트" maxLength={10}
        disabled={busy} value={value} onChange={event => setValue(event.target.value)} />
      {(["set", "credit", "debit"] as const).map(mode => <PixelButton variant={mode === "set" ? "default" : "secondary"} key={mode} size="sm"
        disabled={busy || !valid || (mode !== "set" && amount === 0) || (mode === "debit" && amount > points)}
        onClick={() => change({ action: "points", scope, mode, amount })}>
        {{ set: "설정", credit: "추가", debit: "차감" }[mode]}
      </PixelButton>)}
    </div>
    <div className={styles.group}>
      <div className={styles.identity}>
        <PanelInput label="새 닉네임" aria-invalid={!!name && !!invalid} placeholder="새 닉네임" maxLength={10} disabled={busy} value={name}
          onChange={event => setName(event.target.value)} />
        <PixelButton size="sm" variant="default" disabled={busy || !!invalid || nickname === name}
          onClick={() => change({ action: "nickname", scope, nickname: name })}>닉네임 변경</PixelButton>
        {name && invalid && <span role="alert">{invalid === "INVALID_NICKNAME"
          ? "한글·영문·숫자 2~10자" : "사용할 수 없는 이름입니다."}</span>}
      </div>
      {(["avatar", "title"] as const).map(kind => <EquipmentControl key={kind + ":" + editor.equipped[kind]}
        editor={editor} kind={kind} busy={busy} change={change} />)}
    </div>
  </>;
}
