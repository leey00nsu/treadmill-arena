import { useState } from "react";
import { categories, limit, type Entry } from "./diagnostics";
import { choices, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function DiagnosticControls({ entries }: { entries: Entry[] }) {
  const [filter, setFilter] = useState("");
  const visible = entries.filter(entry => !filter || entry.category === filter);
  return <>
    <PanelSelect label="진단 유형" value={filter} onChange={setFilter}
      options={[{ value: "", label: "전체 이벤트" }, ...choices(categories)]} />
    <span>{visible.length}건 · 최근 {limit}건 보관</span>
    <span>서버 명령은 모든 창에서 공유합니다. 중계·재생 표본은 도구를 펼친 이 창에서만 수집합니다.</span>
    <ol aria-label="이벤트 로그" className={styles.events} tabIndex={0}>
      {visible.length ? visible.map(({ id, at, category, message }) => <li key={id}>
        <time>{new Date(at).toTimeString().slice(0, 8)}</time>
        <b data-category={category}>{categories[category]}</b>
        <span>{message}</span>
      </li>) : <li>해당 기록이 없습니다.</li>}
    </ol>
  </>;
}
