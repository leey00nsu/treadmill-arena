import type { ComponentType, ReactElement } from "react";
import { CHEER_PHRASES, reactionKind, type Phrase } from "../../cheers";
import { PixelButton } from "./pixel-ui";
import styles from "./cheer-buttons.module.css";

const icons = {
  WIN: <><path fill="#e4402c" d="M5 0h2v2h2v3h1V3h1v3h1v4h-2v2H2v-2H0V6h2V4h1v2h1V3h1z"/>
    <path fill="#ffb61c" d="M5 4h2v3h2v4H3V8h2z"/>
    <path fill="#fff6ac" d="M5 8h2v3H5z"/></>,
  HOLD_ON: <><path fill="#63dfee" d="M2 0h8v2h2v8h-2v2H2v-2H0V2h2z"/>
    <path fill="#131313" d="M2 3h2v3H2zm6 0h2v3H8zM4 8h4v3H4z"/></>,
  PUSH: <><path fill="#fb7153" d="M0 1l5 2L7 0l1 4 4-2-2 5 2 4-5-1-4 2V9H0l2-4z"/>
    <path fill="#ffd43b" d="M4 4h4v4H4z"/></>,
  ALL_IN: <><path fill="#6be9aa" d="M0 2h12v8H0z"/>
    <path fill="#195438" d="M1 3h10v6H1z"/>
    <path fill="#ffe456" d="M5 3h2v1h1v4H7v1H5V8H4V4h1z"/></>,
  BOO: <><path fill="var(--pixel-warning)" d="M2 0h8v2h2v8h-2v2H2v-2H0V2h2z"/>
    <path fill="var(--pixel-black)" d="M2 3h3v2H2zm5 0h3v2H7zM4 7h4v4H4z"/></>,
  SLIP: <><path fill="var(--pixel-warning)" d="M8 0h3v3H8zM2 2h3v2h4v2h3v2H8V6H6v3H4v2H2V8H0V6h4V5H2z"/>
    <path fill="var(--pixel-info)" d="M5 10h7v2H5z"/></>,
  TIRED: <><path fill="var(--pixel-warning)" d="M0 2h10v2h2v4h-2v2H0z"/>
    <path fill="var(--pixel-black)" d="M1 3h8v6H1z"/><path fill="var(--pixel-warning)" d="M2 4h2v4H2z"/></>,
  GO_HOME: <><path fill="var(--pixel-warning)" d="M5 0h2v2h2v2h2v2h1v1H0V6h1V4h2V2h2zM2 7h8v5H2z"/>
    <path fill="var(--pixel-black)" d="M5 8h2v4H5z"/></>,
};

export function CheerIcon({ phrase }: { phrase: Phrase }) {
  return <svg width="1.3em" height="1.3em" aria-hidden="true" viewBox="0 0 12 12" shapeRendering="crispEdges">{icons[phrase]}</svg>;
}

const phrases = Object.keys(CHEER_PHRASES) as Phrase[];
const groups = [
  { kind: "cheer", label: "응원" },
  { kind: "boo", label: "야유" },
] as const;

export function CheerButtons({ onSend, disabled, sending, Trigger }: {
  onSend: (phrase: Phrase) => void;
  disabled?: boolean;
  sending?: boolean;
  Trigger?: ComponentType<{ trigger: ReactElement }>;
}) {
  return (
    <div className={styles.phrases}>
      {groups.map(({ kind, label }) => (
        <div key={kind} role="group" aria-label={label} data-kind={kind} className={styles.group}>
          <strong>{label}</strong>
          {phrases.filter(phrase => reactionKind(phrase) === kind).map(phrase => {
            const button = (
              <PixelButton key={phrase} variant={phrase === "WIN" ? "default" : "secondary"}
                busy={sending} disabled={disabled} onClick={Trigger ? undefined : () => onSend(phrase)}>
                <CheerIcon phrase={phrase} />{CHEER_PHRASES[phrase]}
              </PixelButton>
            );
            return Trigger ? <Trigger key={phrase} trigger={button} /> : button;
          })}
        </div>
      ))}
    </div>
  );
}
