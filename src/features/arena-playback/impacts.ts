import { Vector3, type Camera } from "three";
import type { PixelSound } from "../../shared/ui/pixel/effect-audio";
import { motion } from "../../shared/ui/pixel/effect-timeline";
import type { ImpactTimeline, ImpactPoint } from "./events";
import type { ArenaFrame } from "./playback";
import type { RenderedFrame } from "./scene";

type ImpactFrame = Pick<RenderedFrame, "at" | "rear"> & {
  sample: ArenaFrame;
  batches: ReturnType<ImpactTimeline["read"]>;
  camera: Camera;
  width: number;
  height: number;
  podium: boolean;
  reduced: boolean;
  sound: (cue: PixelSound) => void;
};

type Spark = ImpactPoint & { start: number; still: boolean };
const lifetime = { light: 100, medium: 140, heavy: 175, max: 175 };
const diagonals = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
const axes = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function impactAnchor(point: ImpactPoint["point"], camera: Camera, width: number, height: number) {
  const { x, y, z } = new Vector3().copy(point).project(camera);
  if (!(Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1)) return null;
  return { x: Math.round((1 + x) * width / 2), y: Math.round((1 - y) * height / 2) };
}

// The overlay and WebGL canvas share a CSS origin and displacement. HUD stays fixed and
// seat labels move with both. No timers or React updates per contact.
export function createImpactLayer(host: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const style = getComputedStyle(host);
  const color = (token: string) => style.getPropertyValue("--pixel-" + token);
  const ink = color("ink");
  const gold = color("action");
  const coral = color("warning");
  const black = color("black");
  const font = "700 12px " + color("font");
  let sparks: Spark[] = [];
  let pulses: number[] = [];
  let eliminations: number | undefined;
  let quietUntil = 0;
  let offset = 0;

  function paint(c: CanvasRenderingContext2D, spark: Spark, x: number, y: number, age: number) {
    const { level, still } = spark;
    const large = level === "heavy" || level === "max";
    const step = Math.floor(age * 4 / lifetime[level]);
    const accent = level === "light" ? ink : level === "max" ? coral : gold;
    if (still || (level !== "light" && step < 2)) {
      const size = large ? 6 : level === "medium" ? 4 : 2;
      c.fillStyle = black;
      c.fillRect(x - size - 1, y - 2, 2 * size + 2, 4);
      c.fillRect(x - 2, y - size - 1, 4, 2 * size + 2);
      c.fillStyle = accent;
      c.fillRect(x - size, y - 1, 2 * size, 2);
      c.fillRect(x - 1, y - size, 2, 2 * size);
    }
    if (!still) {
      const radius = (level === "light" ? 3 : large ? 7 : 5) + step * (large ? 3 : 2);
      const size = large && step < 3 ? 4 : 2;
      c.fillStyle = accent;
      for (const [dx, dy] of diagonals) {
        c.fillRect(x + dx * radius - size / 2, y + dy * radius - size / 2, size, size);
      }
      if (level !== "light") {
        c.fillStyle = ink;
        for (const [dx, dy] of axes) {
          const length = large ? 6 : 3;
          c.fillRect(x + dx * radius - 1, y + dy * radius - 1, dx * length || 2, dy * length || 2);
        }
      }
    }
    if (level === "max" && age < 110) {
      c.font = font;
      c.textAlign = "center";
      c.lineWidth = 3;
      c.strokeStyle = black;
      c.fillStyle = gold;
      const top = y < 24 ? y + 21 : y - 12;
      c.strokeText("BAM!", x, top);
      c.fillText("BAM!", x, top);
    }
  }

  function draw({ sample, batches, camera, width, height, at, rear, podium, reduced, sound }: ImpactFrame) {
    if (eliminations !== undefined && sample.eliminations.length > eliminations) quietUntil = at + motion.shake;
    eliminations = sample.eliminations.length;
    if (podium || reduced) pulses.length = 0;
    if (!batches.length && !sparks.length && !offset && !pulses.length) return;

    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    sparks = sparks.filter(s => !podium && at - s.start < lifetime[s.level]);
    pulses = pulses.filter(start => at - start < 66);
    for (const batch of batches) {
      if (batch.sound) sound(batch.sound);
      if (batch.shake) pulses.push(at);
      for (const hit of batch.points) sparks.push({ ...hit, start: at, still: reduced });
    }
    // Each tick contributes one two-step pulse, even across a skipped frame.
    const sum = pulses.reduce((total, start) => total + (at - start < 33 ? 1 : -1), 0);
    // The foreground KO already moves the parent. Consume other pulses on
    // schedule without adding displacement to that animation.
    const next = at < quietUntil ? 0 : Math.min(2, Math.max(-2, sum));
    if (next !== offset) {
      offset = next;
      host.style.translate = offset ? offset + "px" : "";
    }
    if (!ctx || !sparks.length) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    for (const spark of sparks) {
      if (reduced) spark.still = true;
      const anchor = impactAnchor(spark.point, camera, width, height);
      if (anchor) paint(ctx, spark, anchor.x, anchor.y, at - spark.start);
    }
    if (rear) {
      const { left, top, right, bottom } = rear.bounds;
      ctx.clearRect(left - 2, top - 2, right - left + 4, bottom - top + 4);
    }
  }

  return {
    canvas, draw,
    clear() {
      eliminations = undefined;
      quietUntil = 0;
      sparks = [];
      pulses = [];
      offset = 0;
      host.style.translate = "";
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    },
    dispose() {
      canvas.remove();
      host.style.translate = "";
    },
  };
}
