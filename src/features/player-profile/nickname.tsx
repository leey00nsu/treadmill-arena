import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Equipment } from "@/entities/collection/types";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { Appearance, outfit, type Catalog } from "../collection/appearance";
import { NicknameRejected, type Profile } from "./use-account-page";
import { saveNickname } from "./use-profile";
import styles from "./profile.module.css";

const deadline = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium",
});

export function Nickname({ initial, points, signal, refresh, catalog, equipped }: {
  catalog: Catalog;
  equipped: Equipment;
  initial: Profile;
  points: number;
  signal: AbortSignal;
  refresh: () => void;
}) {
  const [profile, setProfile] = useState(initial);
  const [mode, setMode] = useState<"idle" | "edit" | "saving" | "saved" | "unknown">("idle");
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(() => !!initial.nextChangeAt && Date.parse(initial.nextChangeAt) > Date.now());
  const input = useRef<HTMLInputElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const { nextChangeAt } = profile;

  useEffect(() => {
    if (!nextChangeAt || !locked) return;
    const timer = window.setTimeout(() => setLocked(false), Date.parse(nextChangeAt) - Date.now());
    return () => window.clearTimeout(timer);
  }, [nextChangeAt, locked]);

  useEffect(() => {
    if (mode === "edit") input.current?.focus();
    if (mode === "saved" || mode === "unknown") notice.current?.focus();
  }, [mode]);

  function cancel() {
    setMode("idle");
    setError("");
    requestAnimationFrame(() => edit.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mode !== "edit" || !input.current) return;
    const nickname = input.current.value;
    if (nickname === profile.publicProfile.nickname) return cancel();
    setMode("saving");
    setError("");
    try {
      const result = await saveNickname(profile, nickname, signal, refresh);
      if (!result || signal.aborted) return;
      setProfile(result);
      setLocked(true);
      setMode("saved");
    } catch (error) {
      if (error instanceof NicknameRejected) {
        setError(error.message);
        setMode("edit");
      } else setMode("unknown");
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
      {mode === "edit" || mode === "saving" ? (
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
          {locked && nextChangeAt ? (
            <p className={styles.deadline}>다음 무료 변경 (한국 시간) <time dateTime={nextChangeAt}>{deadline.format(new Date(nextChangeAt))}</time></p>
          ) : (
            <PixelButton ref={edit} onClick={() => setMode("edit")}>
              닉네임 {profile.isDefault ? "설정" : "변경"}
            </PixelButton>
          )}
        </>
      )}
      <div className={styles.balance}>보유 포인트 <PixelPoints points={points} /></div>
    </>
  );
}
