import styles from "./pixel-theme.module.css";

const sizes = {
  header: [256, 68],
  hero: [512, 200],
  crown: [32, 24],
  trophy: [24, 24],
  coin: [24, 24],
} as const;

type AssetProps = {
  size?: number;
  className?: string;
  label?: string;
};

export function PixelArt({
  name, size, className, label,
}: AssetProps & { name: keyof typeof sizes }) {
  const [width, height] = sizes[name];
  const title = label ?? (name === "header" || name === "hero" ? "Treadmill Arena" : "");
  return (
    <svg className={className} width={size ?? width} height={(size ?? width) * height / width}
      viewBox={`0 0 ${width} ${height}`} shapeRendering="crispEdges"
      aria-hidden={!title} role={title ? "img" : undefined} aria-label={title || undefined}>
      <use href={`/pixel/arena.svg#${name}`} />
    </svg>
  );
}

export const pixelIcons = [
  "eye", "users", "clock", "speed-fast", "flag", "play", "heart",
  "settings-cog", "monitor", "volume-3", "volume-x", "check", "square-alert", "close", "circle-question",
] as const;

export function PixelIcon({
  name, size = 24, className, label,
}: AssetProps & { name: (typeof pixelIcons)[number] }) {
  return (
    <span className={`${styles.icon} ${className ?? ""}`} aria-hidden={!label}
      role={label ? "img" : undefined} aria-label={label}
      style={{ width: size, height: size, maskImage: `url(/pixel/pixelarticons/${name}.svg)` }} />
  );
}
