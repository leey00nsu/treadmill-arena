export type ColliderData = { version: 1; points: number[] };

function hasVolume(points: number[]) {
  const offsets = [];
  for (let i = 3; i < points.length; i += 3) {
    offsets.push([points[i] - points[0], points[i + 1] - points[1], points[i + 2] - points[2]]);
  }

  const edge = offsets.find(([x, y, z]) => Math.hypot(x, y, z) > 1e-9);
  if (!edge) return false;
  const [a, b, c] = edge;
  const normal = offsets
    .map(([x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x])
    .find(([x, y, z]) => Math.hypot(x, y, z) > 1e-9);
  if (!normal) return false;
  const [nx, ny, nz] = normal;
  return offsets.some(([x, y, z]) => Math.abs(nx * x + ny * y + nz * z) > 1e-9);
}

export function isColliderData(value: unknown): value is ColliderData {
  if (!value || typeof value !== "object" || !("version" in value) || !("points" in value)) {
    return false;
  }
  const { version, points } = value;
  return version === 1 && Array.isArray(points) && points.length >= 12 && points.length % 3 === 0
    && points.every((coordinate) => Number.isFinite(coordinate)) && hasVolume(points);
}
