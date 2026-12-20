import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useGameDeadline } from "@/shared/game-deadline";
import type { Equipment } from "@/entities/collection/types";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { Appearance, outfit, type Catalog } from "../collection/appearance";
import { accountChanged } from "./account-updates";
import { accountMutation, NicknameRejected, SessionChanged } from "./account-request";
import { profileQuery, type Profile } from "./use-account-page";
import styles from "./profile.module.css";

const deadline = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium",
});

export function Nickname({ profile, points, signal, refresh, catalog, equipped }: {
  catalog: Catalog;
  equipped: Equipment;
  profile: Profile;
  points: number;
  signal: AbortSignal;
  refresh: () => void;
}) {
  const client = useQueryClient();
  const pending = useRef(false);
  const mutation = useMutation(accountMutation<Profile, { nickname: string }>(
    client, "/api/profile", "nickname", profile.scope, signal,
  ));
  const [status, setStatus] = useState<"idle" | "edit" | "saved" | "unknown">("idle");
  const mode = mutation.isPending ? "saving" : status;
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const { nextChangeAt } = profile;

  const elapsed = useGameDeadline(nextChangeAt);

  useEffect(() => {
    if (mode === "edit") input.current?.focus();
    if (mode === "saved" || mode === "unknown") notice.current?.focus();
  }, [mode]);

  function cancel() {
    setStatus("idle");
    setError("");
    requestAnimationFrame(() => edit.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mode !== "edit" || !input.current || pending.current || signal.aborted) return;
    const nickname = input.current.value;
    if (nickname === profile.publicProfile.nickname) return cancel();
    pending.current = true;
    setError("");
    try {
      const result = await mutation.mutateAsync({ nickname });
      if (signal.aborted) return;
      accountChanged("nickname");
      // Visibility may have been saved independently while the name was in flight.
      client.setQueryData(profileQuery(client).queryKey, current => current?.scope === profile.scope
        ? { ...current, isDefault: result.isDefault, nextChangeAt: result.nextChangeAt,
          publicProfile: { ...current.publicProfile, nickname: result.publicProfile.nickname } }
        : current);
      setStatus("saved");
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionChanged) return refresh();
      if (error instanceof NicknameRejected) {
        setError(error.message);
        setStatus("edit");
      } else setStatus("unknown");
    } finally {
      pending.current = false;
    }
  }

  return (
    <>
      <section className={styles.preview} aria-label="공개 프로필 미리보기">
        <Appearance compact {...outfit(catalog, equipped)} />
        <div>
          <h2><PixelIcon name="eye" size={18} />공개 닉네임</h2>
          <strong dir="auto">{profile.publicProfile.nickname}</strong>
        </div>
      </section>
      {profile.guest ? null : mode === "edit" || mode === "saving" ? (
        <form className={styles.form} onSubmit={submit} onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && mode === "edit") cancel();
        }}>
          <label htmlFor="nickname">새 닉네임</label>
          <input id="nickname" ref={input} defaultValue={profile.isDefault ? "" : profile.publicProfile.nickname}
            autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={mode === "saving"}
            aria-invalid={!!error} aria-describedby={error ? "rules nickname-error" : "rules"}
            onChange={() => setError("")} />
          <p id="rules">완성형 한글·영문·숫자 2~10자 (대소문자 구분)<br />저장 후 7일(168시간)마다 무료로 변경할 수 있어요.</p>
          {error && <p id="nickname-error" role="alert">{error}</p>}
          <div>
            <PixelButton disabled={mode === "saving"} onClick={cancel}>취소</PixelButton>
            <PixelButton variant="default" type="submit" busy={mode === "saving"}>
              {mode === "saving" ? "저장 중…" : "저장"}
            </PixelButton>
          </div>
        </form>
      ) : mode === "unknown" ? (
        <>
          <p ref={notice} tabIndex={-1} role="alert">저장 결과를 확인할 수 없습니다. 다시 조회해 주세요.</p>
          <PixelButton onClick={refresh}>다시 조회</PixelButton>
        </>
      ) : (
        <>
          {mode === "saved" && <p ref={notice} tabIndex={-1} className={styles.saved} role="status">
            <PixelIcon name="check" size={20} />닉네임을 저장했습니다.
          </p>}
          {!elapsed && nextChangeAt ? (
            <p className={styles.deadline}>다음 무료 변경 (한국 시간) <time dateTime={nextChangeAt}>{deadline.format(new Date(nextChangeAt))}</time></p>
          ) : (
            <PixelButton ref={edit} onClick={() => setStatus("edit")}>
              닉네임 {profile.isDefault ? "설정" : "변경"}
            </PixelButton>
          )}
        </>
      )}
      <div className={styles.balance}>보유 포인트 <PixelPoints points={points} /></div>
    </>
  );
}
