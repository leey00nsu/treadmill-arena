import { useId, useLayoutEffect, useRef, useState } from "react";
import type { TrackSettings } from "@/shared/replay/track";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { trackNames } from "../race-preview/contract";
import styles from "./arena.module.css";

function description(track: TrackSettings) {
  switch (track.preset) {
    case "STANDARD":
      return `벨트가 초속 ${track.beltSpeedMetersPerSecond}m로 출발해 ${track.accelerationSeconds}초 동안 초속 ${track.rampEndSpeedMetersPerSecond}m까지 빨라져요. 그 뒤에도 계속 가속해요.`;
    case "STEEP_INCLINE":
      return `경사가 ${track.startInclineDegrees}°로 고정돼요. 기본 트랙보다 가팔라서 뒤로 밀리기 쉬워요.`;
    case "HIGH_SPEED":
      return `벨트가 처음부터 더 빨라요. 초속 ${track.beltSpeedMetersPerSecond}m로 출발해 ${track.accelerationSeconds}초 만에 초속 ${track.rampEndSpeedMetersPerSecond}m까지 올라가요.`;
    case "BRAWL":
      return `폭이 ${track.widthMeters}m로 좁아서 레이서끼리 더 자주 부딪힐 수 있어요.`;
    case "SLIPPERY":
      return "벨트와 레이서 사이의 마찰이 작아서 미끄러지기 쉬워요.";
  }
}

export function TrackHelp({ track }: { track: TrackSettings }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const name = trackNames[track.preset];

  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!;
    const popup = tip.current!;
    const viewport = window.visualViewport;
    function position() {
      const rect = button.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const width = (viewport?.width ?? document.documentElement.clientWidth) - 16;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const above = rect.top - top;
      const below = bottom - rect.bottom;
      popup.style.maxWidth = width + "px";
      popup.style.maxHeight = Math.min(bottom - top, Math.max(above, below)) + "px";
      const x = rect.right - popup.offsetWidth / 2;
      const y = below >= popup.offsetHeight || below >= above ? rect.bottom : rect.top - popup.offsetHeight;
      popup.style.left = Math.max(left, Math.min(x, left + width - popup.offsetWidth)) + "px";
      popup.style.top = Math.max(top, Math.min(y, bottom - popup.offsetHeight)) + "px";
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !button.parentElement?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    position();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, [open]);

  return (
    <span className={styles.track}
      onPointerEnter={event => { if (event.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}>
      <button type="button" ref={trigger} aria-label={`${name} 도움말`} aria-describedby={id}
        aria-expanded={open} onBlur={() => setOpen(false)}
        onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setOpen(true); }}
        onClick={() => setOpen(value => !value)}>
        {name}<PixelIcon name="circle-question" />
      </button>
      <strong id={id} ref={tip} role="tooltip" hidden={!open}>{description(track)}</strong>
    </span>
  );
}
