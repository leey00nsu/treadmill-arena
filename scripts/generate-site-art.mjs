import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";

const root = new URL("../public/", import.meta.url);
const cards = [
  ["home", "watermelon", "cola-can"],
  ["arena", "rubber-duck", "banana"],
  ["racers", "toy-car", "milk-carton"],
  ["shop", "cola-can", "rubber-duck"],
  ["rankings", "banana", "watermelon"],
];
const width = 1200, height = 630;
const asset = (path) => readFileSync(new URL(path, root));
const racer = (name) => asset(`racers/arcade-v2/${name}.png`);

// Sample pixel centers to preserve the pixelated edges of the tab preview.
function duckIcon(duck, size) {
  const icon = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x + 0.5) * duck.width / size);
      const sy = Math.floor((y + 0.5) * duck.height / size);
      const start = (sy * duck.width + sx) * 4;
      duck.data.copy(icon.data, (y * size + x) * 4, start, start + 4);
    }
  }
  return PNG.sync.write(icon);
}

function favicon(duck) {
  const sizes = [16, 32];
  const directory = Buffer.alloc(6 + 16 * sizes.length);
  directory.writeUInt16LE(1, 2); // ICO with PNG frames
  directory.writeUInt16LE(sizes.length, 4);
  let offset = directory.length;
  const frames = sizes.map((size, index) => {
    const frame = duckIcon(duck, size);
    const entry = 6 + 16 * index;
    directory[entry] = directory[entry + 1] = size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(frame.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += frame.length;
    return frame;
  });
  return Buffer.concat([directory, ...frames]);
}

function cardSheet() {
  const font = asset("pixel/galmuri/Galmuri11-Bold.woff2").toString("base64");
  const image = (name) => `data:image/png;base64,${racer(name).toString("base64")}`;
  return `<!doctype html><meta charset="utf-8">
<style>
  @font-face { font-family: Galmuri; src: url(data:font/woff2;base64,${font}); }
  * { box-sizing: border-box; }
  body { margin: 0; }
  img, svg { image-rendering: pixelated; }
  article {
    position: relative; container-type: inline-size; overflow: hidden; isolation: isolate;
    width: ${width}px; height: ${height}px;
    background: radial-gradient(ellipse at 50% 15%, #743106 0%, #281706 36%, #090909 77%);
  }
  article::before {
    content: ""; position: absolute; inset: 0;
    background: repeating-conic-gradient(from 10deg at 50% 90%, #ffc1320d 0 7deg, transparent 7deg 15deg);
  }
  .rail {
    position: absolute; bottom: -5%; width: 100%; height: 34%;
    background: repeating-linear-gradient(#282622 0 1.6cqw, #181715 1.6cqw 2cqw);
    transform: perspective(48cqw) rotateX(53deg);
    border-inline: 2cqw solid #ffb808; box-shadow: 0 0 0 .7cqw #ef641a;
  }
  .hero { position: absolute; width: 77%; height: 57%; top: 5%; left: 11.5%; }
  img { position: absolute; bottom: 1%; width: 28%; filter: drop-shadow(0 1cqw 0 #0008); }
  .left { left: 1%; transform: rotate(-13deg); }
  .right { right: 1%; transform: rotate(16deg); }
  .tag {
    position: absolute; top: 69%; left: 50%; transform: translateX(-50%);
    font: 4cqw Galmuri; white-space: nowrap; color: #15100a; background: #ffd630;
    border: .45cqw solid black; padding: .8cqw 2cqw; box-shadow: 0 .8cqw #d16600;
  }
  .strip {
    position: absolute; height: 1.5cqw; inset-inline: 0; bottom: 0;
    background: repeating-conic-gradient(#eee 0 25%, #171717 0 50%) 0 0/3cqw 3cqw;
  }
</style>
<div style="position:absolute;width:0;height:0">${asset("pixel/arena.svg")}</div>
${cards.map(([, left, right]) => `<article>
  <div class="rail"></div><svg class="hero"><use href="#hero"/></svg>
  <img class="left" src="${image(left)}"><img class="right" src="${image(right)}">
  <div class="tag">실시간 3D 레이스</div><div class="strip"></div>
</article>`).join("")}`;
}

// Render the full sheet in one isolated, offline Chrome session.
function renderCards() {
  const chrome = process.env.CHROME_PATH ?? (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
  const temp = mkdtempSync(join(tmpdir(), "site-art-"));
  const html = join(temp, "cards.html");
  const output = join(temp, "cards.png");
  try {
    writeFileSync(html, cardSheet());
    execFileSync(chrome, [
      "--headless", "--disable-gpu", "--disable-background-networking", "--hide-scrollbars",
      "--force-device-scale-factor=1", "--force-color-profile=srgb", "--virtual-time-budget=1000",
      `--user-data-dir=${join(temp, "profile")}`, `--window-size=${width},${height * cards.length}`,
      `--screenshot=${output}`, pathToFileURL(html).href,
    ]);
    const sheet = PNG.sync.read(readFileSync(output));
    if (sheet.width !== width || sheet.height !== height * cards.length) throw Error("Unexpected sheet size");
    mkdirSync(new URL("og/", root), { recursive: true });
    cards.forEach(([name], index) => {
      const card = new PNG({ width, height });
      PNG.bitblt(sheet, card, 0, index * height, width, height, 0, 0);
      writeFileSync(new URL(`og/${name}.png`, root), PNG.sync.write(card));
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

renderCards();
const duck = PNG.sync.read(racer("rubber-duck"));
writeFileSync(new URL("favicon.ico", root), favicon(duck));
writeFileSync(new URL("apple-touch-icon.png", root), duckIcon(duck, 180));
