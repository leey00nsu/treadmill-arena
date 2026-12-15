"use client";

import { createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { Avatar, TitleBadge, outfit, type Catalog } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import type { RenderedFrame } from "./scene";
import { AudienceAuthor } from "./audience-author";
import { seatLabelPosition, type SeatPointer, type SeatTitle } from "./audience-titles";
import { seats, seatPosition, type SeatedAudience } from "./seating";
import { fallbackHelmet } from "./fallback-helmet";
import type { Rect } from "./labels";
import styles from "./audience-layer.module.css";

export const AudienceCatalog = createContext<Catalog>([]);

export function AudienceProvider({ catalog, children }: { catalog: Catalog; children: ReactNode }) {
  return <AudienceCatalog value={catalog}>{children}</AudienceCatalog>;
}

export type SeatLayer = { draw: (frame: RenderedFrame, popups: readonly Rect[], lights?: ReadonlySet<string>) => Rect[] };

const sections = { front: "정면", left: "왼쪽", right: "오른쪽" };

export function AudienceLayer({ audience, ref, home = false, hidden, hover, onHover }: {
  hover?: SeatTitle; onHover?: (pointer: SeatPointer | null) => void;
  audience: SeatedAudience; ref?: Ref<SeatLayer>; home?: boolean; hidden: boolean;
}) {
  const catalog = useContext(AudienceCatalog);
  const root = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useRef<HTMLElement>(null);
  const labelSize = useRef<ResizeObserverSize | null>(null);
  useLayoutEffect(() => {
    if (!label.current) return;
    const observer = new ResizeObserver(([entry]) => { labelSize.current = entry.borderBoxSize[0]; });
    observer.observe(label.current);
    return () => {
      observer.disconnect();
      labelSize.current = null;
    };
  }, [hover?.key, hover?.title, hover?.nickname]);
  const state = useSyncExternalStore(audience.subscribe, audience.getSnapshot);
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState("");
  const occupied = audience.getPlacement()?.seats.flatMap((member, i) => {
    if (!member) return [];
    const { section, row, column } = seats[i];
    const name = sections[section] + " " + (row + 1) + "열 " + (column + 1) + "번";
    return [{ ...outfit(catalog, member), name, key: member.key, self: member.key === state?.selfKey }];
  }) ?? [];
  const self = occupied.find(s => s.self);
  const current = occupied.find(s => s.key === selected) ?? self ?? occupied[0];

  useImperativeHandle(ref, () => ({
    draw(frame, popups, lights) {
      const { projectSeat, width, height } = frame;
      const reserved: Rect[] = [];
      const layer = root.current;
      if (!layer) return reserved;
      const ownPoint = hover && self && hover.key !== self.key ? projectSeat(self.key) : undefined;
      const ownSeat = ownPoint ? seatPosition(ownPoint, frame) : undefined;
      occupied.forEach(({ self, key }, i) => {
        const button = layer.children[i] as HTMLButtonElement;
        const light = !!lights?.has(key);
        if (button.hasAttribute("data-golden-light") !== light) button.toggleAttribute("data-golden-light", light);
        const point = projectSeat(key);
        const hide = !point || (!!point.edge && !self);
        if (button.hidden !== hide) button.hidden = hide;
        const burst = point?.burst?.toString();
        if (button.dataset.burst !== burst) {
          if (burst) button.dataset.burst = burst;
          else delete button.dataset.burst;
        }
        if (!point || button.hidden) return;
        const edge = !!point.edge;
        const { x, y, size } = seatPosition(point, frame);
        const inset = self && (edge || y + size + 18 > height);
        if (self) {
          const docked = edge && frame.view.mode === "top" && point.y < 1;
          if (button.dataset.docked !== String(docked)) button.dataset.docked = String(docked);
          if (button.dataset.inset !== String(inset)) button.dataset.inset = String(inset);
          const covered = popups.some(r => r.left - 5 < x + size / 2 && r.right + 5 > x - size / 2 &&
            r.top - 10 < y + size && r.bottom + 10 > y);
          if (button.dataset.covered !== String(covered)) button.dataset.covered = String(covered);
        }
        const bottom = y + size + (self && !inset ? 17 : 0);
        if (hover?.key === key && label.current && light) {
          label.current.style.visibility = "hidden";
        } else if (hover?.key === key && label.current) {
          const node = label.current;
          node.style.maxWidth = width - 8 + "px";
          const rect = seatLabelPosition(x, y, bottom, width, height,
            labelSize.current?.inlineSize ?? node.offsetWidth, labelSize.current?.blockSize ?? node.offsetHeight, ownSeat);
          node.style.left = rect.left - x + size / 2 + "px";
          node.style.top = rect.top - y + "px";
          node.style.visibility = "visible";
          reserved.push(rect);
        }
        if (button.dataset.edge !== String(edge)) button.dataset.edge = String(edge);
        button.style.transform = `translate(${x}px,${y}px)`;
        button.style.setProperty("--size", size + "px");
        if (edge) button.style.setProperty("--angle", point.angle + "rad");
        const margin = Math.max(10, size / 2);
        reserved.push({ left: x - margin, right: x + margin, top: y, bottom });
      });
      return reserved;
    },
  }));

  if (!current || (home && !self)) return null;
  function icon(item: Catalog[number], size: number) {
    if (!failed) return <Avatar item={item} size={size} />;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
        {fallbackHelmet.map(([token, path]) => <path key={token} fill={`var(${token})`} d={path} />)}
      </svg>
    );
  }
  function inspect(key: string) {
    onHover?.(null);
    select(key);
    dialog.current?.showModal();
  }
  const index = occupied.indexOf(current);
  function step(delta: number) {
    select(occupied[(index + delta + occupied.length) % occupied.length].key);
  }
  return (
    <div hidden={hidden} className={styles.layer} aria-label="관중석" role="group" onErrorCapture={() => setFailed(true)}>
      {home && self ? (
        <button className={styles.home} onClick={() => inspect(self.key)} aria-label="내 자리와 관중석 확인">
          {icon(self.avatar, 24)} 내 자리
        </button>
      ) : (
        <div ref={root} className={styles.seats}>
          {occupied.map(({ key, self, avatar, title, name }) => (
            <button key={key} className={styles.seat} data-self={self} tabIndex={self ? 0 : -1}
              aria-label={[self && "내 자리", name, avatar.name, title?.name].filter(Boolean).join(" ")}
              onPointerEnter={event => onHover?.({ key, pointerType: event.pointerType })}
              onPointerLeave={() => onHover?.(null)} onPointerCancel={() => onHover?.(null)}
              onClick={() => inspect(key)}>
              {self && <>{icon(avatar, 32)}<i aria-hidden="true" /><b>나</b></>}
              {hover?.key === key && <em ref={label}>
                <AudienceAuthor title={hover.title} nickname={hover.nickname} />
              </em>}
            </button>
          ))}
        </div>
      )}
      <dialog className={styles.viewer} ref={dialog} aria-label="관중석 둘러보기" onClose={() => select("")}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            step(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}>
        <div aria-live="polite">
          <strong>{current.self && "내 자리 · "}{current.name}</strong>
          {selected && current.title && <TitleBadge item={current.title} />}
          {icon(current.avatar, 72)}
          <span className={art.tone} data-grade={current.avatar.grade}>{current.avatar.name}</span>
        </div>
        <footer>
          <button disabled={occupied.length === 1} onClick={() => step(-1)}>이전</button>
          <button disabled={occupied.length === 1} onClick={() => step(1)}>다음</button>
          <button onClick={() => dialog.current?.close()}>닫기</button>
        </footer>
      </dialog>
    </div>
  );
}
