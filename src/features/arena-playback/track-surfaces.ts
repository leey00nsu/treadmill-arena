import type { TrackPreset } from "../../shared/replay/track";

type Paint = CanvasRenderingContext2D;

// Shared by the physical strip and the seat camera's sightline.
export const railStrip = { offset: 0.075, y: 0.148, width: 0.07, height: 0.01 };

// Keep the original rail strips, end caps and speed ramp on the standard deck.
export const railLights = {
  STANDARD:      { strip: 0xffe7ad, side: 0xfd4e32, cap: 0xff553e, slow: 0xfd4529, fast: 0xffcb39, pulse: 0xfffee2 },
  STEEP_INCLINE: { strip: 0xffab39, side: 0xff781c, cap: 0xff781c, slow: 0xff6c13, fast: 0xffae33, pulse: 0xffe9a6 },
  HIGH_SPEED:    { strip: 0x58faff, side: 0x00cde4, cap: 0x00cde4, slow: 0x00a5c8, fast: 0x25f6ff, pulse: 0xc9ffff },
  BRAWL:         { strip: 0xff5c50, side: 0xf21436, cap: 0xf21436, slow: 0xe81230, fast: 0xff5341, pulse: 0xffb496 },
  SLIPPERY:      { strip: 0xd2f7ff, side: 0x7bbcff, cap: 0x7bbcff, slow: 0x669aff, fast: 0x9deaff, pulse: 0xf1ffff },
} satisfies Record<TrackPreset, Record<string, number>>;

// One 2 m tile, top to bottom in canvas space. Mirror the edge paint across the belt.
function edgePainter(ctx: Paint, width: number) {
  return (x: number, y: number, w: number, h: number) => {
    ctx.fillRect(x, y, w, h);
    ctx.fillRect(width - x - w, y, w, h);
  };
}

function rubber(ctx: Paint, width: number, height: number) {
  ctx.fillStyle = "#652a1a";
  ctx.fillRect(0, 0, width, height);
  for (let y = 0; y < height; y += 8) {
    ctx.fillStyle = "#51251e";
    ctx.fillRect(0, y, width, 2);
  }
  for (let x = 0; x < width; x += 4) {
    const rise = Math.floor(Math.min(x, width - x - 4) / 12) * 4;
    for (let y = -128 + rise; y < height; y += 128) {
      ctx.fillStyle = "#a44a21";
      ctx.fillRect(x, y, 4, 38);
      ctx.fillStyle = "#351b19";
      ctx.fillRect(x, y + 7, 4, 25);
    }
  }
  const edge = edgePainter(ctx, width);
  ctx.fillStyle = "#391712";
  edge(0, 0, 56, height);
  ctx.fillStyle = "#ff8522";
  edge(52, 0, 4, height);
  for (let y = 0; y < height; y += 128) {
    edge(18, y + 16, 16, 60);
    for (let x = -20; x <= 20; x += 4) {
      edge(24 + x, y + 72 - Math.abs(x), 4, 22);
      edge(24 + x, y + 104 - Math.abs(x), 4, 10);
    }
  }
}

function carbon(ctx: Paint, width: number, height: number) {
  ctx.fillStyle = "#092834";
  ctx.fillRect(0, 0, width, height);
  for (let y = 0; y < height; y += 16) {
    for (let x = -32 + y % 32; x < width; x += 32) {
      ctx.fillStyle = "#175161";
      ctx.fillRect(x, y, 15, 15);
      ctx.fillStyle = "#2a6973";
      ctx.fillRect(x, y, 15, 4);
      ctx.fillStyle = "#0f3b49";
      ctx.fillRect(x + 16, y, 5, 15);
    }
  }
  for (let x = 96; x < width; x += 64) {
    const y = (x * 3 / 4) % height;
    ctx.fillStyle = "#51deec66";
    ctx.fillRect(x, y, 5, 108);
    ctx.fillRect(x, y - height, 5, 108);
  }
  const edge = edgePainter(ctx, width);
  ctx.fillStyle = "#012333";
  edge(0, 0, 54, height);
  ctx.fillStyle = "#18f2ff";
  edge(8, 0, 14, height);
  edge(34, 0, 12, height);
  ctx.fillStyle = "#bbffff";
  edge(8, 32, 14, 76);
  edge(34, 136, 12, 76);
}

function steel(ctx: Paint, width: number, height: number) {
  ctx.fillStyle = "#59182a";
  ctx.fillRect(0, 0, width, height);
  for (let y = 0; y <= height; y += 32) {
    for (let x = y % 64; x < width; x += 64) {
      for (let i = -16; i <= 16; i += 4) {
        const r = 13 - Math.abs(i) * 0.75;
        ctx.fillStyle = "#320e1e";
        ctx.fillRect(x + i, y - r + 5, 4, r * 2);
        ctx.fillStyle = "#ae3d46";
        ctx.fillRect(x + i, y - r, 4, r * 2);
        ctx.fillStyle = "#ea6660";
        ctx.fillRect(x + i, y - r, 4, 4);
      }
    }
  }
  const edge = edgePainter(ctx, width);
  ctx.fillStyle = "#220f1b";
  edge(0, 0, 48, height);
  ctx.fillStyle = "#ff3040";
  for (let y = -64; y < height; y += 64) {
    for (let x = 0; x < 44; x += 4) edge(x, y + x, 4, 32);
  }
}

function ice(ctx: Paint, width: number, height: number) {
  const blue = ctx.createLinearGradient(0, 0, width, 0);
  blue.addColorStop(0, "#477baa");
  blue.addColorStop(0.18, "#285c99");
  blue.addColorStop(0.5, "#184481");
  blue.addColorStop(0.82, "#285c99");
  blue.addColorStop(1, "#477baa");
  ctx.fillStyle = blue;
  ctx.fillRect(0, 0, width, height);

  // Facets and thin split reflections meet across the vertical repeat.
  const cracks = new Path2D(`
    M0 90L85 76 114 82 130 78 210 110 239 148 282 165 315 221 303 253 324 292 340 310
    M210 110L168 70 174 55 143 24
    M239 148L254 191 249 207
    M315 221L273 233 236 225
    M640 132L567 158 535 152 462 201 411 210 373 240
    M535 152L515 118 480 107 454 72 420 60
    M515 118L538 80 536 65
    M462 201L465 218 517 251
  `);
  for (const y of [-height, 0]) {
    ctx.save();
    ctx.translate(0, y);
    ctx.fillStyle = "#8ddaf639";
    ctx.fill(new Path2D("M0 90L130 40 210 110 86 76Z M210 110L274 136 380 50 340 118Z M411 210L563 150 522 217 310 319Z"));
    ctx.fillStyle = "#adefff36";
    ctx.fill(new Path2D("M38 240L270 134 224 176 10 275Z M500 97L640 14 640 60Z M240 274L450 165 381 220Z"));
    ctx.strokeStyle = "#14448599";
    ctx.lineWidth = 6;
    ctx.stroke(cracks);
    ctx.translate(0, -2);
    ctx.strokeStyle = "#9edcf6ae";
    ctx.lineWidth = 3;
    ctx.stroke(cracks);
    ctx.restore();
  }
  const edge = edgePainter(ctx, width);
  for (let i = 0; i < 42; i++) {
    const x = (i * 31) % 97;
    const y = (i * 79) % height;
    const length = 18 + (i * 23) % 100;
    ctx.fillStyle = x < 32 ? "#9adaff95" : "#95ecff43";
    edge(x, y, 5, length);
    edge(x, y - height, 5, length);
  }
  for (const [x, y, radius] of [[38, 58, 30], [148, 193, 18], [361, 116, 25], [598, 176, 29]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#86bee4";
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(-2, 0, 4, radius);
      ctx.fillRect(-7, radius - 10, 14, 4);
      ctx.rotate(Math.PI / 3);
    }
    ctx.restore();
  }
}

export const specialSurfaces = {
  STEEP_INCLINE: rubber,
  HIGH_SPEED: carbon,
  BRAWL: steel,
  SLIPPERY: ice,
} satisfies Record<Exclude<TrackPreset, "STANDARD">, (ctx: Paint, width: number, height: number) => void>;
