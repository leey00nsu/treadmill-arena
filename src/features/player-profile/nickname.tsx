import { useEffect, useRef, useState, type FormEvent } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { NicknameRejected, saveNickname, type Profile } from "./use-profile";
import styles from "./profile.module.css";

const deadline = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium",
});

function PublicPreview({ profile }: { profile: Profile["publicProfile"] }) {
  return (
    <section className={styles.preview} aria-label="공개 프로필 미리보기">
      <svg role="img" aria-label="기본 픽셀 아바타" width="88" height="88" viewBox="0 0 24 24" shapeRendering="crispEdges">
        <path fill="var(--pixel-black)" d="M8 2h8v1h2v1h1v2h2v3h1v7h-2v2h-2v1h2v2h1v3H3v-3h1v-2h2v-1H5v-2H3v-2H2V8h1V6h2V4h1V3h2z" />
        <path fill="var(--pixel-action)" d="M8 3h8v1h2v2h1v2H8v1H6v6H4v-2H3V9h1V7h2V5h2zm-1 12h3v1h9v1h-2v1H8v-1H7zM4 24v-3h2v-1h2v4zm12 0v-4h2v1h2v3z"/>
        <path fill="var(--pixel-ink)" d="M8 4h4v1H8v1H6V5h2zm1 16h6v1h-2v3h-2v-3H9z"/>
        <path fill="var(--pixel-warning)" d="M3 10h3v2H3zm11-7h2v5h-2zM8 17h9v1H8z"/>
        <path fill="var(--pixel-info)" d="M9 10h11v1H9zm1 1h2v2h-2zm6 0h2v2h-2z"/>
        <path fill="var(--pixel-bevel)" d="M8 13h1v1h11v1H9v-1H8z"/>
      </svg>
      <div>
        <h2><PixelIcon name="eye" size={18} />공개 닉네임</h2>
        <strong dir="auto">{profile.nickname}</strong>
      </div>
    </section>
  );
}

export function Nickname({ initial, points, signal, refresh }: {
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
      <PublicPreview profile={profile.publicProfile} />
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
