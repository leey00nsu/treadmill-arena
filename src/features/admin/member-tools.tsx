import { useRef, useState } from "react";
import type {
  AdminAchievementReceipt, AdminAchievements, AdminPointReceipt, AdminUser, AdminUsers,
} from "@/entities/admin/types";
import { accountChanged } from "../player-profile/account-updates";
import { pointsChanged } from "../point-wallet/updates";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { useAdminAccess, AdminError, kst, points, request, useRead } from "./client";
import { Retry, UserSearch } from "./controls";
import { AchievementForm, PointForm, type Change } from "./member-forms";
import styles from "./dashboard.module.css";

const rejected: Record<string, string> = {
  ACCOUNT_MISSING: "대상 회원을 찾지 못했습니다.",
  STALE_BALANCE: "잔액이 바뀌었습니다. 현재 잔액을 확인하고 다시 입력하세요.",
  BALANCE_LIMIT: "예약 지급분을 포함한 잔액이 상한을 넘습니다.",
  INSUFFICIENT_POINTS: "차감할 잔액이 부족합니다.",
  PENDING_ACTIVITIES: "처리 중인 활동이 있습니다. 잠시 뒤 업적을 다시 조회하세요.",
  STALE_ACHIEVEMENT: "업적 상태가 바뀌었습니다. 현재 상태를 다시 확인하세요.",
  KEY_CONFLICT: "다른 조치에 사용된 요청입니다. 서버 로그를 확인하세요.",
  INVALID_ORIGIN: "현재 주소에서는 변경할 수 없습니다.",
  INVALID_REQUEST: "변경할 내용과 사유를 다시 확인하세요.",
};

function Member({ id, review, refresh }: {
  id: string; review: (change: Change, member: AdminUser) => void; refresh: () => void;
}) {
  const query = "?userId=" + encodeURIComponent(id);
  const user = useRead<AdminUsers>("users" + query);
  const goals = useRead<AdminAchievements>("achievements" + query);
  const member = user.data?.items.find(item => item.userId === id);
  if (user.pending) return <p role="status">회원 정보 조회 중…</p>;
  if (!member) return <Retry retry={refresh}>회원 정보를 확인할 수 없습니다.</Retry>;
  const props = { member, review: (change: Change) => review(change, member) };

  return <>
    <div className={styles.line}>
      <div>
        <h3 className={styles.gold}>{member.nickname ?? "닉네임 미설정"} · 보유 {points(member.points)}</h3>
        <small>회원 ID {member.userId}</small>
      </div>
      <button className={styles.choice} onClick={refresh}>회원 새로고침</button>
    </div>
    <div className={styles.tools}>
      <PointForm {...props} />
      {goals.pending ? <p role="status">업적 조회 중…</p> : goals.data?.targetId === id
        ? <AchievementForm items={goals.data.items} {...props} />
        : <Retry retry={goals.retry}>업적을 확인할 수 없습니다.</Retry>}
    </div>
  </>;
}

type Confirmation = Change & { member: AdminUser };
type Receipt = AdminPointReceipt | AdminAchievementReceipt;

export function MemberTools({ onSaved }: { onSaved: () => void }) {
  const access = useAdminAccess();
  const [user, setUser] = useState<AdminUser>();
  const [version, setVersion] = useState(0);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [phase, setPhase] = useState<"ready" | "saving" | "unknown">("ready");
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const writing = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const feedback = useRef<HTMLDivElement>(null);

  function reset() {
    setConfirmation(undefined);
    setNotice(undefined);
    setOpen(false);
    setVersion(v => v + 1);
  }

  function review(change: Change, member: AdminUser) {
    if (confirmation || member.userId !== user?.userId) return;
    opener.current = document.activeElement as HTMLElement;
    setNotice(undefined);
    setConfirmation({ ...change, member });
    setOpen(true);
  }

  function close() {
    setOpen(false);
    if (phase === "ready") setConfirmation(undefined);
  }

  async function save() {
    if (!confirmation || writing.current || confirmation.body.targetId !== user?.userId) return;
    const { body, member, summary } = confirmation;
    writing.current = true;
    setPhase("saving");
    try {
      const path = "amount" in body ? "points" : "achievements";
      const receipt = await request<Receipt>(access, path, AbortSignal.timeout(20000), body);
      if (receipt.targetId !== body.targetId || !receipt.actionId ||
          ("amount" in body ? !("ledgerId" in receipt) :
            !("achievementId" in receipt) || receipt.achievementId !== body.achievementId)) {
        throw new Error("Unconfirmed response");
      }
      const time = kst(receipt.occurredAt);
      const ref = "ledgerId" in receipt ? " · 원장 #" + receipt.ledgerId : "";
      reset();
      setNotice({ error: false, text: (member.nickname ?? member.userId) + " · " + summary +
        " 처리 완료 · " + time + " (KST)" + ref + " · 조치 ID " + receipt.actionId });
      if ("ledgerId" in receipt) pointsChanged("admin");
      else accountChanged("reward");
      onSaved();
    } catch (error) {
      const reason = error instanceof AdminError && rejected[error.code];
      if (!reason) {
        // A lost response may already have committed. Keep the exact body and
        // block new intents, even when the operator closes the dialog.
        setPhase("unknown");
        return;
      }
      reset();
      setNotice({ text: reason, error: true });
    } finally {
      writing.current = false;
    }
    setPhase("ready");
  }

  const busy = phase === "saving";
  const locked = phase !== "ready";
  return <section aria-label="회원별 운영 조치">
    <PixelPanel className={styles.panel}>
      <h2>회원별 운영 조치</h2>
      <fieldset disabled={locked} className={styles.fields}>
        <UserSearch value={user} change={next => { reset(); setUser(next); }} />
      </fieldset>
      <div ref={feedback} tabIndex={-1}>
        {notice && <p role={notice.error ? "alert" : "status"} className={notice.error ? styles.debit : styles.success}>{notice.text}</p>}
        {!open && locked && <div className={styles.group}>
          <span role="status">{busy ? "저장 중…" : "저장 결과를 확인하지 못했습니다."}</span>
          <PixelButton size="sm" onClick={() => setOpen(true)}>요청 다시 보기</PixelButton>
        </div>}
      </div>
      {user ? <fieldset disabled={locked} className={styles.fields}>
        <Member key={version} id={user.userId} review={review} refresh={reset} />
      </fieldset> : <p>변경할 회원을 선택하세요. 같은 닉네임은 회원 ID로 구분하세요.</p>}
    </PixelPanel>
    <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
      {confirmation && <DialogContent className={theme.theme + " " + styles.dialog}
        onCloseAutoFocus={e => {
          e.preventDefault();
          const button = opener.current;
          if (button?.isConnected && !button.matches(":disabled")) button.focus();
          else feedback.current?.focus();
        }}>
        <DialogTitle className={styles.gold}>변경 내용 확인</DialogTitle>
        <DialogDescription className={styles.subject}>
          {confirmation.member.nickname ?? "닉네임 미설정"} · 회원 ID {confirmation.body.targetId}
        </DialogDescription>
        <strong>{confirmation.summary}</strong>
        {confirmation.impact && <p>{confirmation.impact}</p>}
        <p>사유 · {confirmation.body.reason}</p>
        {phase === "unknown" && <p role="alert">저장 결과를 확인하지 못했습니다. 같은 요청을 다시 보내 결과를 확인하세요. 이미 처리된 조치는 중복 적용되지 않습니다.</p>}
        <div className={styles.line}>
          <PixelButton size="sm" onClick={close}>{locked ? "닫기" : "취소"}</PixelButton>
          <PixelButton size="sm" variant="default" busy={busy} onClick={save}>
            {busy ? "저장 중…" : locked ? "같은 요청 결과 확인" : "변경 확정"}
          </PixelButton>
        </div>
      </DialogContent>}
    </Dialog>
  </section>;
}
