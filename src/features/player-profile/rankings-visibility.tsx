import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { accountChanged } from "./account-updates";
import { accountMutation, request, RequestRejected, SessionChanged } from "./account-request";
import { profileQuery, type Profile } from "./use-account-page";
import styles from "./profile.module.css";

// Keep an unconfirmed choice across profile refreshes within this tab only.
function pendingChoice(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function remember(key: string, target?: boolean) {
  try {
    if (target === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, String(target));
  } catch {
    // Without browser storage the current mounted view still reconciles.
  }
}

export function RankingsVisibility({ profile, signal, refresh }: {
  profile: Profile;
  signal: AbortSignal;
  refresh: () => void;
}) {
  const client = useQueryClient();
  const toggle = useRef<HTMLButtonElement>(null);
  const visible = profile.rankingsPublic;
  const pending = useRef(false);
  const mutation = useMutation(accountMutation<Profile, { rankingsPublic: boolean }>(
    client, "/api/profile", "visibility", profile.scope, signal,
  ));
  const key = "rankings.pending." + profile.scope;
  const [status, setStatus] = useState<"idle" | "checking" | "saved" | "failed" | "unknown">(
    () => pendingChoice(key) === String(!profile.rankingsPublic) ? "unknown" : "idle",
  );
  const phase = mutation.isPending ? "saving" : status;
  const busy = phase === "saving" || phase === "checking";
  const uncertain = phase === "unknown" || busy;

  useEffect(() => {
    if (pendingChoice(key) === String(profile.rankingsPublic)) remember(key);
  }, [key, profile.rankingsPublic]);

  async function save(checkOnly = false) {
    if (busy || pending.current || signal.aborted) return;
    pending.current = true;
    try {
      await reconcile(checkOnly);
    } finally {
      pending.current = false;
    }
  }

  async function reconcile(checkOnly: boolean) {
    const target = !visible;
    const confirm = (result: Profile) => {
      if (result.rankingsPublic !== target) return false;
      remember(key);
      accountChanged("visibility");
      client.setQueryData(profileQuery(client).queryKey, current => current?.scope === profile.scope
        ? { ...current, rankingsPublic: result.rankingsPublic } : current);
      setStatus("saved");
      return true;
    };

    if (!checkOnly) {
      remember(key, target);
      try {
        const result = await mutation.mutateAsync({ rankingsPublic: target });
        if (signal.aborted || confirm(result)) return;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SessionChanged) return refresh();
        if (error instanceof RequestRejected && phase !== "unknown") {
          remember(key);
          setStatus("failed");
          return;
        }
      }
    }

    // A GET that races an unfinished POST can still see the old committed value.
    // Read again without resending the write. Only the requested value confirms it.
    setStatus("checking");
    for (const delay of [0, 350, 1000, 2000]) {
      if (delay) await new Promise(resolve => window.setTimeout(resolve, delay));
      if (signal.aborted) return;
      try {
        const result = await request<Profile>(client, "/api/profile", signal, profile.scope, { verify: "visibility" });
        if (signal.aborted || confirm(result)) return;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SessionChanged) return refresh();
        break;
      }
    }
    setStatus("unknown");
  }

  return (
    <section className={styles.visibility} aria-labelledby="rankings-label">
      <div>
        <h2 id="rankings-label"><PixelIcon name="eye" size={18} />랭킹 공개</h2>
        {uncertain ? <span role="status">확인 중</span> : <PixelButton ref={toggle} role="switch" aria-labelledby="rankings-label" aria-describedby="rankings-help"
          aria-checked={visible}
          onClick={() => void save()}>
          {visible ? "공개" : "비공개"}
        </PixelButton>}
      </div>
      <p id="rankings-help">공개하면 네 부문에 닉네임과 착용 외형, 기록이 표시됩니다. 꺼도 내 기록과 관중석 외형은 유지됩니다.</p>
      <p role="status">
        {phase === "saving" && "저장 중…"}
        {phase === "checking" && "저장 결과 확인 중…"}
        {phase === "saved" && (visible ? "랭킹을 공개했습니다." : "랭킹을 비공개로 변경했습니다.")}
      </p>
      {phase === "failed" && <div>
        <p role="alert">저장하지 못했습니다. 기존 설정을 유지합니다.</p>
        <PixelButton size="sm" onClick={() => { toggle.current?.focus(); void save(); }}>다시 시도</PixelButton>
      </div>}
      {phase === "unknown" && <div>
        <p role="alert">{visible ? "비공개" : "공개"} 전환 결과가 아직 확인되지 않았습니다.</p>
        <PixelButton size="sm" onClick={() => { toggle.current?.focus(); void save(true); }}>다시 조회</PixelButton>
        <PixelButton size="sm" onClick={() => void save()}>{visible ? "비공개" : "공개"}로 다시 저장</PixelButton>
      </div>}
    </section>
  );
}
