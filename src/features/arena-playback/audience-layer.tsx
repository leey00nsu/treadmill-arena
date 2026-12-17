"use client";

import { createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { PixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import { Avatar, TitleBadge, type Catalog } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import type { RenderedFrame } from "./scene";
import { AudienceAuthor } from "./audience-author";
import { seatLabelPosition, type SeatPointer, type SeatTitle } from "./audience-titles";
import { seats, seatPosition, type SeatedAudience } from "./seating";
import { seatOutfit } from "./audience-avatar";
import { fallbackHelmet } from "./fallback-helmet";
import type { Rect } from "./labels";
import styles from "./audience-layer.module.css";

export const AudienceCatalog = createContext<Catalog>([]);

export function AudienceProvider({ catalog, children }: { catalog: Catalog; children: ReactNode }) {
  return <AudienceCatalog value={catalog}>{children}</AudienceCatalog>;
}

export type SeatLayer = { draw: (frame: RenderedFrame, popups: readonly Rect[], lights?: ReadonlySet<string>, banner?: Rect) => Rect[] };

function overlaps(banner: Rect | undefined, left: number, top: number, right: number, bottom: number) {
  return banner && left < banner.right && right > banner.left && top < banner.bottom && bottom > banner.top;
}

const sections = { front: "정면", left: "왼쪽", right: "오른쪽" };

export function AudienceLayer({ audience, ref, hidden, hover, onHover }: {
  hover?: SeatTitle; onHover?: (pointer: SeatPointer | null) => void;
  audience: SeatedAudience; ref?: Ref<SeatLayer>; hidden: boolean;
}) {
  const catalog = useContext(AudienceCatalog);
  const feedback = useContext(PixelFeedback);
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
    return [{ ...seatOutfit(catalog, member), name, key: member.key, self: member.key === state?.selfKey }];
  }) ?? [];
  const self = occupied.find(s => s.self);
  const current = occupied.find(s => s.key === selected) ?? self ?? occupied[0];

  useImperativeHandle(ref, () => ({
    draw(frame, popups, lights, banner) {
      const { projectSeat, width, height, marqueeBounds } = frame;
      const blocked = (left: number, top: number, right: number, bottom: number) =>
        overlaps(banner, left, top, right, bottom) || overlaps(marqueeBounds, left, top, right, bottom);
      const reserved: Rect[] = [];
      const layer = root.current;
      if (!layer) return reserved;
      const ownPoint = frame.view.mode !== "seat" && hover && self && hover.key !== self.key ? projectSeat(self.key) : undefined;
      const ownSeat = ownPoint ? seatPosition(ownPoint, frame, banner) : undefined;
      occupied.forEach(({ self, key }, i) => {
        const button = layer.children[i] as HTMLButtonElement;
        const light = !!lights?.has(key);
        if (button.hasAttribute("data-golden-light") !== light) button.toggleAttribute("data-golden-light", light);
        const point = projectSeat(key);
        const hide = !point || (self ? frame.view.mode === "seat" : !!point.edge);
        if (button.hidden !== hide) button.hidden = hide;
        const burst = point?.burst?.toString();
        if (button.dataset.burst !== burst) {
          if (burst) button.dataset.burst = burst;
          else delete button.dataset.burst;
        }
        if (!point || button.hidden) return;
        const edge = !!point.edge;
        const { x, y, size } = seatPosition(point, frame, banner);
        const inset = self && (edge || y + size + 18 > height);
        let top = y;
        let bottom = y + size;
        if (self) {
          // Flip only a marker that crosses the announcement. Its 15px line
          // sits 2px below the seat unless inset into the offscreen indicator.
          const mx = edge ? x - size / 2 : x;
          const my = inset ? bottom - 15 : bottom + 2;
          const flip = blocked(mx - 10, my, mx + 10, my + 15);
          const above = flip && y >= 19 && !blocked(mx - 10, y - 18, mx + 10, y - 3);
          if (above) top -= 18;
          if (!inset && !flip) bottom += 17;
          const marker = above ? "above" : flip ? "hidden" : "normal";
          if (button.dataset.marker !== marker) button.dataset.marker = marker;
          const docked = edge && frame.view.mode === "top" && point.y < 1;
          if (button.dataset.docked !== String(docked)) button.dataset.docked = String(docked);
          if (button.dataset.inset !== String(inset)) button.dataset.inset = String(inset);
          const covered = popups.some(r => r.left - 5 < x + size / 2 && r.right + 5 > x - size / 2 &&
            r.top - 10 < y + size && r.bottom + 10 > y);
          if (button.dataset.covered !== String(covered)) button.dataset.covered = String(covered);
        }
        if (hover?.key === key && label.current && light) {
          label.current.style.visibility = "hidden";
        } else if (hover?.key === key && label.current) {
          const node = label.current;
          node.style.maxWidth = width - 8 + "px";
          const rect = seatLabelPosition(x, top, bottom, width, height,
            labelSize.current?.inlineSize ?? node.offsetWidth, labelSize.current?.blockSize ?? node.offsetHeight, ownSeat);
          if (blocked(rect.left, rect.top, rect.right, rect.bottom)) {
            const h = rect.bottom - rect.top;
            rect.top = rect.top < top ? bottom + 5 : top - h - 5;
            rect.bottom = rect.top + h;
          }
          node.style.left = rect.left - x + size / 2 + "px";
          node.style.top = rect.top - y + "px";
          const clear = rect.top >= 0 && rect.bottom <= height && !blocked(rect.left, rect.top, rect.right, rect.bottom);
          node.style.visibility = clear ? "visible" : "hidden";
          if (clear) reserved.push(rect);
        }
        if (button.dataset.edge !== String(edge)) button.dataset.edge = String(edge);
        button.style.transform = `translate(${x}px,${y}px)`;
        button.style.setProperty("--size", size + "px");
        if (edge) button.style.setProperty("--angle", point.angle + "rad");
        const margin = Math.max(10, size / 2);
        reserved.push({ left: x - margin, right: x + margin, top, bottom });
      });
      return reserved;
    },
  }));

  if (!current) return null;
  function icon(item: ReturnType<typeof seatOutfit>["avatar"], size: number) {
    if ("id" in item && !failed) return <Avatar item={item} size={size} />;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
        {"path" in item ? <path fill={item.fill} d={item.path} /> :
          fallbackHelmet.map(([token, path]) => <path key={token} fill={`var(${token})`} d={path} />)}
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
      <dialog className={styles.viewer} ref={dialog} aria-label="관중석 둘러보기" onClose={() => select("")}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            if (event.isTrusted && occupied.length > 1) feedback?.interact();
            step(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}>
        <div aria-live="polite">
          <strong>{current.self && "내 자리 · "}{current.name}</strong>
          {selected && current.title && <TitleBadge item={current.title} />}
          {icon(current.avatar, 72)}
          <span className={art.tone} data-grade={"grade" in current.avatar ? current.avatar.grade : undefined}>{current.avatar.name}</span>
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
