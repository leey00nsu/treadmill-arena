import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { asc, eq, inArray, or } from "drizzle-orm";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { racers } from "../../shared/db/schema";
import { getBaseRacerSeedRows, type RacerAssetVersion } from "./base-racers";
import { normalizeRacerName } from "./normalize-name";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Racer = typeof racers.$inferSelect;
type Seed = ReturnType<typeof getBaseRacerSeedRows>[number];

const catalogs = { base: getBaseRacerSeedRows("base"), "arcade-v2": getBaseRacerSeedRows() };

function samePhysics(row: Racer, seed: Seed) {
  return row.mass === seed.mass && row.friction === seed.friction && row.restitution === seed.restitution;
}

function targetVersion(): RacerAssetVersion {
  const version = process.env.RACER_ASSET_VERSION ?? "arcade-v2";
  if (version !== "base" && version !== "arcade-v2") throw new Error("Invalid RACER_ASSET_VERSION.");
  return version;
}

async function requireAsset(assetUrl: string) {
  const path = resolve("public", assetUrl.slice(1));
  const file = await stat(path).catch(() => undefined);
  if (!file?.isFile() || file.size === 0) {
    throw new Error(`Missing, inaccessible, or empty base racer asset: public${assetUrl}.`);
  }
}

export function storedVersion(row: Racer, seed: Seed): RacerAssetVersion {
  const { id, normalizedName } = seed;
  if (row.id !== id) {
    throw new Error(`Base racer name collision for "${id}": normalized name "${normalizedName}" belongs to another ID.`);
  }
  if (row.creatorId !== null || row.status !== seed.status || row.normalizedName !== normalizedName ||
      normalizeRacerName(row.name) !== normalizedName) {
    throw new Error(`Base racer ID collision: "${id}" belongs to a different racer.`);
  }
  // 외부 주소와 세대가 섞인 쌍은 자동으로 덮어쓰지 않는다.
  if (row.glbUrl === `/racers/arcade-v2/${id}.glb` && row.thumbnailUrl === `/racers/arcade-v2/${id}.png`) return "arcade-v2";
  const legacy = (url: string | null, ext: string) =>
    url === `/racers/base/${id}.${ext}` || url === `/props/base/${id}.${ext}`;
  if (legacy(row.glbUrl, "glb") && legacy(row.thumbnailUrl, "png")) return "base";
  throw new Error(`Unknown asset paths for base racer "${id}".`);
}

export async function syncBaseRacers(tx: Transaction, mode: "initialize" | "seed" | "schedule") {
  const target = targetVersion();
  const seeds = catalogs[target];
  // 원복 후에도 양쪽 경기의 배포 파일이 필요하다.
  await Promise.all(Object.values(catalogs).flat().flatMap(({ glbUrl, thumbnailUrl }) => [
    requireAsset(glbUrl), requireAsset(thumbnailUrl),
  ]));

  const existing = await tx.select().from(racers).where(or(
    inArray(racers.id, seeds.map(r => r.id)),
    inArray(racers.normalizedName, seeds.map(r => r.normalizedName)),
  )).orderBy(asc(racers.id)).for("update");
  const versions = new Set<RacerAssetVersion>();
  const physics = new Set<RacerAssetVersion>();
  for (const row of existing) {
    const seed = seeds.find(r => r.id === row.id) ?? seeds.find(r => r.normalizedName === row.normalizedName)!;
    const version = storedVersion(row, seed);
    versions.add(version);
    const source = catalogs[version].find(r => r.id === row.id)!;
    if (!isDeepStrictEqual(row.colliderData, source.colliderData)) {
      throw new Error(`Unknown collider for base racer "${row.id}".`);
    }
    if (samePhysics(row, source)) physics.add(version);
    else if (samePhysics(row, catalogs.base.find(r => r.id === row.id)!)) physics.add("base");
  }

  // 후보 초기화는 현재 실행기의 세대를 유지한다. 비어 있는 카탈로그만 대상 세대로 시작한다.
  if (mode === "initialize" && (versions.size > 1 || physics.size > 1)) {
    throw new Error("Mixed base racer asset versions or physics.");
  }
  const version = mode === "initialize" ? versions.values().next().value ?? target : target;
  const missing = catalogs[version].filter(seed => !existing.some(row => row.id === seed.id));
  // 구 실행기의 arcade-v2 카탈로그를 보충할 때도 당시의 기본 물리값을 쓴다.
  if (mode === "initialize" && version === "arcade-v2" && physics.has("base")) {
    for (const [i, seed] of missing.entries()) {
      const { mass, friction, restitution } = catalogs.base.find(r => r.id === seed.id)!;
      missing[i] = { ...seed, mass, friction, restitution };
    }
  }
  const inserted = mode === "schedule" ? 0 : missing.length;
  if (inserted) await tx.insert(racers).values(missing);

  let updated = 0;
  if (mode !== "initialize") {
    for (const row of existing) {
      const seed = seeds.find(r => r.id === row.id)!;
      const { glbUrl, thumbnailUrl, colliderData, mass, friction, restitution } = seed;
      // 세 물리값이 함께 등록된 기본값일 때만 전환한다. 개별 수정값은 묶음 그대로 유지한다.
      const previous = catalogs[target === "base" ? "arcade-v2" : "base"].find(r => r.id === row.id)!;
      const stats = samePhysics(row, previous) && !samePhysics(row, seed) ? { mass, friction, restitution } : undefined;
      if (!stats && row.glbUrl === glbUrl && row.thumbnailUrl === thumbnailUrl) continue;
      if (mode === "schedule" && missing.length) throw new Error("Incomplete base racer catalog.");
      await tx.update(racers).set({ glbUrl, thumbnailUrl, colliderData, ...stats }).where(eq(racers.id, row.id));
      updated++;
    }
  }
  return { version, inserted, updated, kept: existing.length - updated };
}
