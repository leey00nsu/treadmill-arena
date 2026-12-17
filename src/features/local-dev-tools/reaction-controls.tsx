import { useState } from "react";
import { CHEER_PHRASES, GOLDEN_CHEER_PRICE, GOLDEN_PHRASES, type Phrase, type PositivePhrase } from "@/shared/cheers";
import { MAX_SPECTATORS } from "@/shared/local-dev/crowd";
import { sections, type ReactionAction } from "@/shared/local-dev/reactions";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { CrowdStatus } from "./crowd.server";
import { choices, intervals, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function ReactionControls({ status, busy, change }: {
  status: CrowdStatus; busy: boolean; change: (action: ReactionAction) => void;
}) {
  const { race } = status.betting;
  const last = status.reactions;
  const [value, setValue] = useState("5");
  const [section, setSection] = useState<keyof typeof sections>("all");
  const [mode, setMode] = useState<"random" | "bet" | "lanes">("random");
  const [lanes, setLanes] = useState<number[]>([]);
  const [golden, setGolden] = useState(false);
  const [goldenPhrase, setGoldenPhrase] = useState<PositivePhrase | "random">("random");
  const [phrase, setPhrase] = useState<Phrase | "ratio">("WIN");
  const [ratio, setRatio] = useState("70");
  const [intervalMs, setIntervalMs] = useState(0);
  const count = Number(value);
  const racing = race?.live.some(Boolean);
  const valid = Number.isInteger(count) && count >= 1 && count <= MAX_SPECTATORS &&
    (golden || phrase !== "ratio" || (ratio !== "" && Number.isInteger(+ratio) && +ratio >= 0 && +ratio <= 100)) &&
    (mode !== "lanes" || (lanes.length > 0 && lanes.every(n => race?.live[n - 1])));
  function submit() {
    if (!race) return;
    const common = { action: "reaction", raceId: race.id, count, section, intervalMs,
      target: mode === "lanes" ? lanes : mode } as const;
    change(golden ? { ...common, op: "golden", message: goldenPhrase }
      : { ...common, op: "send", message: phrase === "ratio" ? +ratio : phrase });
  }

  return <>
    <strong>입장 {status.online}명</strong>
    <span>{race && `#${race.round} · `}{racing ? "전송 가능 · 계정당 3초 간격" : "경기 중에만 전송 가능"}</span>
    <div className={styles.group}>
      <PanelSelect label="반응 종류" value={golden} onChange={setGolden} options={[
        { value: false, label: "일반 응원·야유" },
        { value: true, label: `황금 확성기 · ${GOLDEN_CHEER_PRICE}P · 경기당 1회` },
      ]} />
      <PanelSelect label="관중 구역" value={section} onChange={setSection}
        options={choices(sections).map(option => ({ ...option, label: option.label + " 구역" }))} />
      <PanelInput label="전송 인원" type="number" min={1} max={MAX_SPECTATORS} value={value}
        onChange={e => setValue(e.target.value)} />
      <PanelSelect label="응원 대상" value={mode} onChange={setMode}
        options={choices({ random: "생존 레이서 랜덤", lanes: "직접 선택 · 복수 가능", bet: "각자 베팅한 레이서" })} />
      {mode === "lanes" && race && <div role="group" aria-label="대상 레이서" className={styles.targets}>
        {race.names.map((name, index) => {
          const n = index + 1;
          const selected = lanes.includes(n);
          const out = racing && !race.live[index];
          return <PixelButton key={n} size="sm" disabled={out && !selected} aria-pressed={selected}
            onClick={() => setLanes(selected ? lanes.filter(lane => lane !== n) : [...lanes, n])}>
            {selected && <PixelIcon name="check" size={18} />}{n}번 {name}{out && " · 탈락"}
          </PixelButton>;
        })}
        {lanes.length > 1 && <span>선택 순서대로 분배 · {lanes.join(" → ")}</span>}
      </div>}
      {golden ? <PanelSelect wide label="황금 확성기 문구" value={goldenPhrase} onChange={setGoldenPhrase} options={[
        { value: "random", label: "전용 문구 랜덤" },
        ...Object.entries(GOLDEN_PHRASES).map(([id, { icon, text }]) => ({
          value: id as PositivePhrase, label: `${icon} ${text}`,
        })),
      ]} /> : <PanelSelect label="응원과 야유 문구" value={phrase} onChange={setPhrase}
        options={[...choices(CHEER_PHRASES), { value: "ratio", label: "응원·야유 비율" }]} />}
      {!golden && phrase === "ratio" && <PanelInput label="응원 (%) · 나머지 야유" type="number"
        min={0} max={100} value={ratio} onChange={e => setRatio(e.target.value)} />}
      <PanelSelect label="전송 간격" value={intervalMs} onChange={setIntervalMs}
        options={intervals("동시 전송", [250, 500, 1000, 3000, 5000, 10000])} />
      <PixelButton size="sm" variant="default" disabled={busy || !valid || !racing || !!last?.pending || !status.online}
        onClick={submit}>
        {golden ? "황금 확성기 신청" : "반응 전송"}
      </PixelButton>
    </div>
    {last && <div role="status" className={styles.group}>
      <strong>#{last.round} {last.golden ? "황금 접수" : "전송"} {last.accepted} / {last.requested}명</strong>
      {last.golden && <span>송출 {last.golden.sent}건 · 미송출 반환 {last.golden.refunded}건</span>}
      {!!last.duplicate && <span>이미 사용 {last.duplicate}명</span>}
      {!!last.poor && <span>잔액 부족 {last.poor}명</span>}
      {!!last.pending && <span>대기 {last.pending}명</span>}
      {!!last.shortage && <span>{last.shortage}명 부족</span>}
      {!!last.noBet && <span>미베팅 제외 {last.noBet}명</span>}
      {!!last.cooldown && <span>3초 제한 {last.cooldown}명</span>}
      {!!last.eliminated && <span>대상 탈락 {last.eliminated}명</span>}
      {!!last.departed && <span>연결 종료 {last.departed}명</span>}
      {!!last.closed && <span>경기 종료 {last.closed}명</span>}
      {!!last.failed && <span>처리 실패 {last.failed}명</span>}
    </div>}
    {status.error && <span role="alert">{status.error}</span>}
  </>;
}
