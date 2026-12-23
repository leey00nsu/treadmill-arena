import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { RankingVisibility } from "@/shared/rankings";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { accountChanged } from "./account-updates";
import { accountMutation, request, RequestRejected, SessionChanged } from "./account-request";
import { profileQuery, type Profile } from "./use-account-page";
import styles from "./profile.module.css";

type Props = {
  profile: Profile;
  signal: AbortSignal;
  refresh: () => void;
  pending: boolean | undefined;
  setPending: (value: boolean | undefined) => void;
};

type Check = { target: boolean; source: "save" | "rejected" | "resume" | "manual" };

export function RankingsVisibility({ profile, signal, refresh, pending, setPending }: Props) {
  const client = useQueryClient();
  const toggle = useRef<HTMLButtonElement>(null);
  const visible = profile.rankingsPublic;
  const locked = useRef(false);
  const mutation = useMutation(accountMutation<Profile, RankingVisibility>(
    client, "/api/profile", "visibility", profile.scope, signal,
  ));
  const [check, setCheck] = useState<Check | null>(() => pending === undefined ? null : { target: pending, source: "resume" });
  const [notice, setNotice] = useState<{ visible: boolean; saved: boolean } | null>(null);
  const busy = mutation.isPending || !!check;
  const uncertain = pending !== undefined && !busy;

  useEffect(() => {
    if (!check || signal.aborted) return;
    const controller = new AbortController();
    const active = AbortSignal.any([signal, controller.signal]);
    const { target, source } = check;
    const scope = profile.scope;
    async function verify() {
      // The original POST may still be committing when the tab returns.
      // Only repeat the scoped read. Never replay a pending write.
      const read = () => request<Profile>(client, "/api/profile", active, scope, { verify: "rankingsPublic" });
      let result = await read();
      // A dropped POST can be queued before it reaches the row lock.
      // Back off through the request timeout, then offer a read-only retry.
      for (const delay of [350, 1000, 2000, 4000, 8000]) {
        if (active.aborted || result.rankingsPublic === target || source === "rejected" || source === "manual") break;
        await new Promise(resolve => window.setTimeout(resolve, delay));
        if (active.aborted) return;
        result = await read();
      }
      if (active.aborted) return;
      const confirmed = result.rankingsPublic === target;
      client.setQueryData(profileQuery(client).queryKey, current => current?.scope === scope
        ? { ...current, rankingsPublic: result.rankingsPublic } : current);
      if (confirmed) accountChanged("visibility");
      setNotice(confirmed && source !== "save" ? null : { visible: result.rankingsPublic, saved: confirmed });
      if (confirmed || source === "rejected" || source === "manual") setPending(undefined);
      setCheck(null);
      locked.current = false;
    }
    void verify().catch(() => {
      if (active.aborted) return;
      accountChanged("visibility");
      refresh();
    });
    return () => controller.abort();
  }, [check, client, profile.scope, refresh, setPending, signal]);

  async function save() {
    if (busy || uncertain || locked.current || signal.aborted) return;
    locked.current = true;
    const target = !visible;
    setPending(target);
    setNotice(null);
    try {
      await mutation.mutateAsync({ rankingsPublic: target });
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionChanged) return refresh();
      if (error instanceof RequestRejected) return setCheck({ target, source: "rejected" });
    }
    if (!signal.aborted) setCheck({ target, source: "save" });
  }

  return (
    <section className={styles.visibility} aria-labelledby="rankingsPublic">
      <div>
        <h2 id="rankingsPublic"><PixelIcon name="eye" size={18} />랭킹 공개</h2>
        {uncertain ? <PixelButton onClick={() => setCheck({ target: pending, source: "manual" })}>
          설정 다시 확인
        </PixelButton> : <PixelButton ref={toggle} role="switch" aria-labelledby="rankingsPublic" aria-describedby="rankingsPublic-help"
          aria-checked={visible} aria-disabled={busy} aria-busy={busy} onClick={() => void save()}>
          {visible ? "공개" : "비공개"}
        </PixelButton>}
      </div>
      <p id="rankingsPublic-help">
        참여 조건을 충족하면 닉네임과 착용 외형, 부문별 기록이 공개됩니다.
        이번 주·이번 달 베팅 수익과 전체 보유 포인트도 포함됩니다. 끄면 모든 순위표에서 빠집니다.
      </p>
      <p role="status">
        {mutation.isPending && "저장 중…"}
        {check && "저장 결과 확인 중…"}
        {uncertain && "변경을 확인하지 못했습니다. 서버 설정을 다시 확인해 주세요."}
        {!signal.aborted && notice?.visible === visible && notice.saved && "랭킹 공개 설정을 저장했습니다."}
      </p>
      {!uncertain && !signal.aborted && notice?.visible === visible && !notice.saved && <div>
        <p role="alert">변경을 확인하지 못했습니다. 현재 서버 설정을 표시합니다.</p>
        <PixelButton size="sm" onClick={() => { toggle.current?.focus(); void save(); }}>다시 시도</PixelButton>
      </div>}
    </section>
  );
}
