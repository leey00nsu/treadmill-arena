import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { visibilityFields, type RankingVisibility, type VisibilityField } from "@/shared/rankings";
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

const settings = {
  rankingsPublic: {
    label: "랭킹 공개",
    help: "닉네임, 착용 외형과 부문별 기록을 공개합니다. 끄면 아래 선택은 유지되고 모든 순위표에서 빠집니다.",
  },
  bettingProfitPublic: {
    label: "베팅 수익",
    help: "이번 주·이번 달의 정산 지급액에서 원금을 뺀 합계입니다. 기간 내 승패 10경기 이상, 수익이 0P를 넘으면 공개됩니다.",
  },
  holdingsPublic: {
    label: "보유 포인트",
    help: "현재 잔액과 미정산 베팅 원금을 합한 금액입니다. 통산 승패 10경기부터 전체 순위에 0P도 공개됩니다.",
  },
};

type Props = {
  profile: Profile;
  signal: AbortSignal;
  refresh: () => void;
};

export function RankingsVisibility(props: Props) {
  return visibilityFields.map(field => <VisibilitySwitch key={field} field={field} {...props} />);
}

function VisibilitySwitch({ profile, signal, refresh, field }: Props & { field: VisibilityField }) {
  const { label, help } = settings[field];
  const global = field === "rankingsPublic";
  const client = useQueryClient();
  const toggle = useRef<HTMLButtonElement>(null);
  const visible = profile[field];
  const pending = useRef(false);
  const mutation = useMutation(accountMutation<Profile, Partial<RankingVisibility>>(
    client, "/api/profile", "visibility", profile.scope, signal,
  ));
  const key = "rankings.pending." + (global ? "" : field + ".") + profile.scope;
  const [status, setStatus] = useState<"idle" | "checking" | "saved" | "failed" | "unknown">(
    () => pendingChoice(key) === String(!visible) ? "unknown" : "idle",
  );
  const phase = mutation.isPending ? "saving" : status;
  const busy = phase === "saving" || phase === "checking";
  const uncertain = phase === "unknown" || busy;

  useEffect(() => {
    if (pendingChoice(key) === String(visible)) remember(key);
  }, [key, visible]);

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
      if (result[field] !== target) return false;
      remember(key);
      accountChanged("visibility");
      client.setQueryData(profileQuery(client).queryKey, current => current?.scope === profile.scope
        ? { ...current, [field]: target } : current);
      setStatus("saved");
      return true;
    };

    if (!checkOnly) {
      remember(key, target);
      try {
        await mutation.mutateAsync({ [field]: target });
        if (signal.aborted) return;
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
        const result = await request<Profile>(client, "/api/profile", signal, profile.scope, { verify: field });
        if (signal.aborted || confirm(result)) return;
      } catch {
        // Hide the whole profile until the current cookie and settings are known.
        if (!signal.aborted) {
          accountChanged("visibility");
          refresh();
        }
        return;
      }
    }
    setStatus("unknown");
  }

  return (
    <section className={styles.visibility} aria-labelledby={field}>
      <div>
        <h2 id={field}><PixelIcon name="eye" size={18} />{label}</h2>
        {uncertain ? <span role="status">확인 중</span> : <PixelButton ref={toggle} role="switch" aria-labelledby={field} aria-describedby={field + "-help"}
          aria-checked={visible}
          onClick={() => void save()}>
          {global ? (visible ? "공개" : "비공개") : (visible ? "켜짐" : "꺼짐")}
        </PixelButton>}
      </div>
      <p id={field + "-help"}>{help}
        {!global && !profile.rankingsPublic && " 지금은 랭킹 공개가 꺼져 있어 비공개입니다."}
      </p>
      <p role="status">
        {phase === "saving" && "저장 중…"}
        {phase === "checking" && "저장 결과 확인 중…"}
        {phase === "saved" && `${label} 설정을 저장했습니다.`}
      </p>
      {phase === "failed" && <div>
        <p role="alert">저장하지 못했습니다. 기존 설정을 유지합니다.</p>
        <PixelButton size="sm" onClick={() => { toggle.current?.focus(); void save(); }}>다시 시도</PixelButton>
      </div>}
      {phase === "unknown" && <div>
        <p role="alert">설정 변경 결과가 아직 확인되지 않았습니다.</p>
        <PixelButton size="sm" onClick={() => { toggle.current?.focus(); void save(true); }}>다시 조회</PixelButton>
        <PixelButton size="sm" onClick={() => void save()}>{visible ? "끄기" : "켜기"} 다시 저장</PixelButton>
      </div>}
    </section>
  );
}
