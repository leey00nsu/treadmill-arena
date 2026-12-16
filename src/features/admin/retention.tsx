import type { AdminRetention } from "@/entities/admin/types";
import { PixelBadge, PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { kst, useRead } from "./client";
import styles from "./dashboard.module.css";

function size(bytes: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024;
    i++;
  }
  return bytes.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + " " + units[i];
}

function count(n: number) {
  return n.toLocaleString("ko-KR") + "건";
}

function Reasons({ rows }: { rows: [string, number][] }) {
  return <dl className={styles.reasons}>
    {rows.map(([label, n]) => <div className={styles.line} key={label}>
      <dt>{label}</dt><dd>{count(n)}</dd>
    </div>)}
  </dl>;
}

function Job({ name, job, hint }: { name: string; job: AdminRetention[keyof AdminRetention]; hint: string }) {
  const measurement = job?.measurement;
  const m = measurement?.metrics;
  return <article className={styles.job}>
    <div className={styles.line}>
      <h3>{name}</h3>
      {job ? <PixelBadge tone={job.failures ? "warning" : "success"}>
        {job.failures ? "작업 실패" : "작업 성공"}
      </PixelBadge> : <small>작업 기록 없음</small>}
    </div>
    {measurement && m ? <>
      <div className={styles.group}>
        <strong>{"databaseBytes" in m ? size(m.databaseBytes) : size(m.bytes)}</strong>
        <small>{"raceBytes" in m ? "경기·출전 " + size(m.raceBytes) : "로컬 파일 합계"}</small>
      </div>
      <small className={measurement.stale ? styles.gold : undefined}>
        {measurement.stale ? "오래된 측정" : "측정"} · {kst(measurement.measuredAt)}
      </small>
    </> : <p><b>미측정</b> · {hint}</p>}
    {job && <>
      <div className={styles.run}>
        {m && <span>측정 시 대상 <b>{count(m.eligible)}</b></span>}
        <span>최근 처리 <b>{count(job.processed)}</b></span>
        <span className={job.failures ? styles.debit : undefined}>실패 <b>{count(job.failures)}</b></span>
      </div>
      <small>
        최근 성공 · {job.succeededAt ? kst(job.succeededAt) : "기록 없음"}
        {job.failedAt && <span className={styles.debit}><br />최근 실패 · {kst(job.failedAt)}</span>}
      </small>
    </>}
    {m && <details className={styles.transactions}>
      <summary>{"raceBytes" in m ? "경기 보호 사유와 업적 상세" : "디렉터리 보호 사유"}</summary>
      {"raceBytes" in m ? <>
        <p>경기마다 우선하는 사유 하나만 집계합니다.</p>
        <Reasons rows={[
          ["최신 경기", m.protected.latest], ["진행 중", m.protected.active],
          ["종료·취소 후 7일 미만", m.protected.recent], ["정산 대기", m.protected.unsettled],
          ["응원 처리 대기", m.protected.reaction], ["업적 처리 대기", m.protected.activity],
          ["전원 탈락 후속 처리", m.protected.allOut], ["기록 확인 필요", m.protected.invalid],
        ]} />
        <h4>업적 잔여 상세</h4>
        <Reasons rows={[
          ["정리 대상", m.achievementEligible], ["미처리", m.achievementPending],
          ["처리 후 30일 미만", m.achievementRecent], ["30일 경과 · 근거 보존", m.achievementEvidence],
        ]} />
      </> : <Reasons rows={[
        ["경기 참조로 보호", m.protected.reference], ["미참조 · 24시간 미만", m.protected.recent],
        ["링크·파일 확인 필요", m.protected.unsafe],
      ]} />}
    </details>}
  </article>;
}

export function Retention() {
  const { data, failed, pending, retry } = useRead<AdminRetention>("retention");
  return <section aria-label="저장량과 자동 정리">
    <PixelPanel className={styles.panel}>
      <div className={styles.line}>
        <h2>저장량과 자동 정리</h2>
        <PixelButton size="sm" busy={pending} onClick={retry}>{failed ? "다시 시도" : "결과 새로고침"}</PixelButton>
      </div>
      {pending && <p role="status">저장량과 정리 결과 조회 중…</p>}
      {failed && <p role="alert">저장량과 정리 결과를 불러오지 못했습니다.</p>}
      {data && <>
        <div className={styles.jobs}>
          <Job name="데이터베이스" job={data.races} hint="아직 경기 집계가 없습니다." />
          <Job name="리플레이" job={data.replays} hint="로컬 저장소를 사용할 때만 집계합니다." />
        </div>
        <p>정리 전 저장량과 대상 수를 표시합니다. 처리 건수는 최근 작업에서 정리한 경기 수와 리플레이 디렉터리 수입니다. 모든 시각은 한국 시각입니다.</p>
      </>}
    </PixelPanel>
  </section>;
}
