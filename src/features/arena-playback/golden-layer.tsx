import {
  useCallback, useContext, useImperativeHandle, useLayoutEffect, useRef, useSyncExternalStore, type Ref,
} from "react";
import { goldenMessage } from "@/shared/cheers";
import { Avatar, outfit } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import { AudienceCatalog } from "./audience-layer";
import type { ArenaAudio } from "./arena-audio";
import type { GoldenBoard } from "./golden-board";
import { labelBox, type Rect } from "./labels";
import type { RenderedFrame } from "./scene";
import type { SeatProjection } from "./spectators";
import styles from "./golden-layer.module.css";

type Placement = { rects: Rect[]; lights: Set<string> };
export type GoldenDisplay = { draw: (frame: RenderedFrame) => Placement };

function obstacles(screen: HTMLElement, frame: RenderedFrame) {
  const blocked: Rect[] = [];
  const banner = screen.querySelector<HTMLElement>("[data-arena-banner]");
  if (banner) {
    const origin = screen.getBoundingClientRect();
    const box = banner.getBoundingClientRect();
    blocked.push({ left: box.left - origin.left - 6, top: box.top - origin.top - 6,
      right: box.right - origin.left + 6, bottom: box.bottom - origin.top + 9 });
  }
  if (frame.rear) blocked.push(frame.rear.bounds);
  if (frame.view.mode === "winner") {
    const winner = frame.labels[frame.view.lane];
    if (winner) blocked.push(labelBox(winner, { left: 0, top: 0, right: frame.width, bottom: frame.height }));
  }
  return blocked;
}

export function GoldenLayer({ board, audio, reduced, fallback, ref, reactionSize }: {
  reactionSize?: (frame: RenderedFrame) => { width: number; height: number } | undefined;
  board: GoldenBoard; audio: ArenaAudio; reduced: boolean; fallback: boolean; ref?: Ref<GoldenDisplay>;
}) {
  const items = useSyncExternalStore(board.subscribe, board.getSnapshot);
  const catalog = useContext(AudienceCatalog);
  const root = useRef<HTMLDivElement>(null);
  const last = useRef<RenderedFrame | null>(null);
  const paint = useCallback((frame: RenderedFrame | null, at: number) => {
    const layer = root.current!;
    const placement: Placement = { rects: [], lights: new Set() };
    if (!items.length) {
      if (layer.dataset.docked) {
        delete layer.dataset.docked;
        layer.style.height = "";
        layer.style.marginTop = "";
      }
      audio.goldenCrowd([], []);
      return placement;
    }
    const screen = layer.previousElementSibling as HTMLElement;
    const nodes = Array.from(layer.children) as HTMLElement[];
    // The dock's own height depends on line wrapping. Only the scene can
    // determine the breakpoint, including fractional dimensions near a cutoff.
    const box = screen.getBoundingClientRect();
    const size = box.width < 335 || box.height < 230 ? "small"
      : box.width < 700 || box.height < 300 ? "narrow" : "normal";
    if (layer.dataset.size !== size) layer.dataset.size = size;
    const byId = new Map(items.map((item, index) => [item.id, nodes[index]]));
    function measure(id: string, edge: SeatProjection["edge"]) {
      const node = byId.get(id);
      if (!node) return;
      if (node.dataset.edge !== (edge ?? "")) node.dataset.edge = edge ?? "";
      const rect = node.getBoundingClientRect();
      return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
    }
    const width = layer.clientWidth;
    const common = { width, at, measure };
    const active = !document.hidden && width > 0;
    const sceneHeight = screen.clientHeight;
    const scene = active && frame && board.draw({
      reactionSize: reactionSize?.(frame),
      ...common, height: sceneHeight, allowDock: true, projectSeat: frame.projectSeat, blocked: obstacles(screen, frame),
    });
    // A large podium or a short screen can consume every free strip. In that
    // case add one measured row outside the scene, before the camera buttons.
    const mixed = !!scene && scene.visible.some(v => v.rect.top >= sceneHeight);
    const docked = mixed || (active && (!scene || !scene.visible.length));
    const firstHeight = docked && !mixed ? measure(items[0].id, "waiting")!.height : 0;
    const height = !docked ? 0 : frame ? firstHeight : Math.max(firstHeight, screen.clientHeight);
    const draw = scene && scene.visible.length ? scene : board.draw({
      ...common, height, blocked: [], projectSeat: key => {
        const point = frame?.projectSeat(key);
        return point?.edge ? point : undefined;
      },
    });
    if (docked !== !!layer.dataset.docked) {
      if (docked) layer.dataset.docked = "true";
      else delete layer.dataset.docked;
    }
    const rowHeight = Math.max(0, ...draw.visible.map(v => v.rect.bottom));
    // Keep scene coordinates for both layers and reserve only the overflow row.
    layer.style.marginTop = mixed ? -sceneHeight + "px" : "";
    layer.style.height = docked ? rowHeight + "px" : "";
    const visible = draw.visible.map(v => v.item.id);
    audio.goldenCrowd(draw.started, visible);
    items.forEach(({ id, senderKey }, index) => {
      const node = nodes[index];
      const placed = draw.visible.find(v => v.item.id === id);
      if (node.dataset.visible !== String(!!placed)) node.dataset.visible = String(!!placed);
      if (!placed) {
        node.style.visibility = "hidden";
        delete node.dataset.burst;
        return;
      }
      const { rect, pointer } = placed;
      node.style.visibility = "visible";
      node.style.left = rect.left + "px";
      node.style.top = rect.top + "px";
      if (draw.started.includes(id) && !reduced) node.dataset.burst = "true";
      if (reduced) delete node.dataset.burst;
      if (!docked || (mixed && rect.top < sceneHeight)) placement.rects.push(rect);
      placement.lights.add(senderKey);
      if (pointer.from && pointer.to) {
        const { from, to } = pointer;
        const dx = to.x - from.x, dy = to.y - from.y;
        const line = node.firstElementChild as HTMLElement;
        line.style.transform = `translate(${from.x - rect.left}px,${from.y - rect.top}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${Math.hypot(dx, dy)})`;
      } else {
        node.style.setProperty("--angle", pointer.angle + "rad");
      }
    });
    return placement;
  }, [audio, board, items, reduced, reactionSize]);

  useImperativeHandle(ref, () => ({
    draw(frame) {
      last.current = frame;
      return paint(frame, frame.at);
    },
  }), [paint]);

  useLayoutEffect(() => {
    if (fallback) last.current = null;
    paint(last.current, performance.now());
    if (!fallback || !items.length) return;
    let raf: number;
    function tick() {
      paint(null, performance.now());
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paint, fallback, items]);

  useLayoutEffect(() => () => {
    board.pause(performance.now());
    audio.goldenCrowd([], []);
  }, [audio, board]);

  return (
    <div className={styles.layer} ref={root} role="log" aria-label="황금 응원" data-reduced={reduced}>
      {items.map(item => {
        const { avatar, title } = outfit(catalog, item);
        return (
          <div className={styles.bubble} key={item.id} data-golden-bubble="" data-self={item.self}
            data-section={item.section} data-sender={item.senderKey} data-phrase={item.phrase}>
            <i className={styles.line} aria-hidden="true" />
            <div className={styles.card}>
              <div className={styles.face}>
                <Avatar item={avatar} size={24} label={avatar.name} />
                <i aria-hidden="true" />
              </div>
              <div className={styles.copy}>
                <div className={styles.author}>
                  {title && <strong className={art.tone} data-grade={title.grade}>[{title.name}]</strong>}
                  <span>{item.nickname}</span>
                </div>
                <div>{goldenMessage(item.phrase, item.name)}</div>
              </div>
            </div>
            <i className={styles.fireworks} aria-hidden="true" />
          </div>
        );
      })}
    </div>
  );
}
