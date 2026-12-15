import arcadeColliders from "./arcade-colliders.json";
import baseColliders from "./base-colliders.json";
import { isColliderData } from "./collider";
import { normalizeRacerName } from "./normalize-name";

const manifest = {
  CYLINDER: [
    {
      id: "cola-can",
      name: "콜라 캔",
      base: { mass: 0.55, friction: 0.36, restitution: 0.4 },
      "arcade-v2": { mass: 0.52, friction: 0.4, restitution: 0.41 },
      rollingScore: 76,
      stabilityScore: 43,
      tags: ["#잘구름", "#경량"],
    },
    {
      id: "blue-duct-tape",
      name: "청테이프",
      base: { mass: 0.9, friction: 0.72, restitution: 0.22 },
      "arcade-v2": { mass: 0.78, friction: 0.65, restitution: 0.23 },
      rollingScore: 69,
      stabilityScore: 60,
      tags: ["#접지력", "#잘구름"],
    },
    {
      id: "instant-noodle-cup",
      name: "컵라면",
      base: { mass: 0.45, friction: 0.49, restitution: 0.19 },
      "arcade-v2": { mass: 0.5, friction: 0.49, restitution: 0.2 },
      rollingScore: 48,
      stabilityScore: 52,
      tags: ["#경량", "#변수창출"],
    },
  ],
  ROUND: [
    {
      id: "watermelon",
      name: "수박",
      base: { mass: 1.55, friction: 0.43, restitution: 0.24 },
      "arcade-v2": { mass: 1.04, friction: 0.46, restitution: 0.32 },
      rollingScore: 87,
      stabilityScore: 37,
      tags: ["#중량", "#잘구름"],
    },
    {
      id: "tennis-ball",
      name: "테니스공",
      base: { mass: 0.4, friction: 0.58, restitution: 0.78 },
      "arcade-v2": { mass: 0.84, friction: 0.31, restitution: 0.47 },
      rollingScore: 95,
      stabilityScore: 22,
      tags: ["#고탄성", "#잘구름"],
    },
    {
      id: "egg",
      name: "달걀",
      base: { mass: 0.5, friction: 0.32, restitution: 0.31 },
      "arcade-v2": { mass: 0.57, friction: 0.32, restitution: 0.31 },
      rollingScore: 71,
      stabilityScore: 28,
      tags: ["#경량", "#변수창출"],
    },
  ],
  BOX: [
    {
      id: "brick",
      name: "벽돌",
      base: { mass: 1.6, friction: 0.84, restitution: 0.1 },
      "arcade-v2": { mass: 1.29, friction: 0.85, restitution: 0.46 },
      rollingScore: 10,
      stabilityScore: 94,
      tags: ["#초중량탱커", "#접지력"],
    },
    {
      id: "milk-carton",
      name: "우유팩",
      base: { mass: 1.05, friction: 0.57, restitution: 0.16 },
      "arcade-v2": { mass: 1.15, friction: 0.5, restitution: 0.17 },
      rollingScore: 22,
      stabilityScore: 72,
      tags: ["#중량", "#안정적"],
    },
    {
      id: "smartphone",
      name: "스마트폰",
      base: { mass: 0.68, friction: 0.3, restitution: 0.14 },
      "arcade-v2": { mass: 1.24, friction: 0.12, restitution: 0.2 },
      rollingScore: 9,
      stabilityScore: 91,
      tags: ["#납작형", "#안정적"],
    },
  ],
  IRREGULAR: [
    {
      id: "banana",
      name: "바나나",
      base: { mass: 0.46, friction: 0.41, restitution: 0.2 },
      "arcade-v2": { mass: 0.58, friction: 0.41, restitution: 0.2 },
      rollingScore: 35,
      stabilityScore: 33,
      tags: ["#경량", "#변수창출"],
    },
    {
      id: "rubber-duck",
      name: "러버덕",
      base: { mass: 0.63, friction: 0.66, restitution: 0.56 },
      "arcade-v2": { mass: 0.85, friction: 0.57, restitution: 0.37 },
      rollingScore: 27,
      stabilityScore: 64,
      tags: ["#탄성", "#접지력"],
    },
    {
      id: "toy-car",
      name: "미니카",
      base: { mass: 0.78, friction: 0.39, restitution: 0.29 },
      "arcade-v2": { mass: 0.4, friction: 0.24, restitution: 0.56 },
      rollingScore: 43,
      stabilityScore: 79,
      tags: ["#안정적", "#변수창출"],
    },
  ],
} as const;

const colliderSets = { base: baseColliders, "arcade-v2": arcadeColliders };
export type RacerAssetVersion = keyof typeof colliderSets;

// 과거의 별칭과 별도 경로는 구형으로 유지한다. CDN 원점과 쿼리는 세대 판정에서 제외한다.
export function modelVersion(glbUrl: string, id?: string): RacerAssetVersion {
  const path = new URL(glbUrl, "https://arena.invalid").pathname;
  const version = path.startsWith("/racers/arcade-v2/") ? "arcade-v2" : "base";
  if (id && /^\/(racers\/(base|arcade-v2)|props\/base)\//.test(path) &&
      path !== `/racers/${version}/${id}.glb` && path !== `/props/base/${id}.glb`) {
    throw new Error("출전 레이서와 모델 주소가 일치하지 않습니다.");
  }
  return version;
}

export function replayCollider(id: string, glbUrl: string) {
  const colliders = colliderSets[modelVersion(glbUrl, id)];
  if (Object.hasOwn(colliders, id)) return colliders[id as keyof typeof colliders];
}

function isGrade(score: number) {
  return Number.isInteger(score) && score >= 0 && score <= 100;
}

export function getBaseRacerSeedRows(version: RacerAssetVersion = "arcade-v2") {
  const colliders: Readonly<Record<string, unknown>> = colliderSets[version];
  const ids = new Set<string>();
  const names = new Set<string>();
  const archetypes = Object.keys(manifest) as (keyof typeof manifest)[];
  const rows = archetypes.flatMap((archetype) => {
    const entries = manifest[archetype];
    if (entries.length !== 3) {
      throw new Error(`Expected three base racers for ${archetype}.`);
    }

    return entries.map(entry => {
      const { id, name, rollingScore, stabilityScore, tags } = entry;
      const { mass, friction, restitution } = entry[version];
      const normalizedName = normalizeRacerName(name);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || ids.has(id)) {
        throw new Error(`Invalid or duplicate base racer ID: ${id}.`);
      }
      if (!normalizedName || names.has(normalizedName)) {
        throw new Error(`Empty or duplicate normalized name for base racer "${id}".`);
      }
      if (
        !Number.isFinite(mass) || mass <= 0 ||
        !Number.isFinite(friction) || friction < 0 ||
        !Number.isFinite(restitution) || restitution < 0 || restitution > 1 ||
        !isGrade(rollingScore) || !isGrade(stabilityScore)
      ) {
        throw new Error(`Invalid initial stats for base racer "${id}".`);
      }
      if (!tags.length || tags.some((tag) => !/^#\S+$/.test(tag)) || new Set(tags).size !== tags.length) {
        throw new Error(`Invalid tags for base racer "${id}".`);
      }

      const colliderData = colliders[id];
      if (!Object.hasOwn(colliders, id) || !isColliderData(colliderData)) {
        throw new Error(`Missing or invalid collider for base racer "${id}".`);
      }

      ids.add(id);
      names.add(normalizedName);
      return {
        id,
        name,
        normalizedName,
        creatorId: null,
        status: "READY" as const,
        archetype,
        glbUrl: `/racers/${version}/${id}.glb`,
        thumbnailUrl: `/racers/${version}/${id}.png`,
        colliderData,
        mass,
        friction,
        restitution,
        rollingScore,
        stabilityScore,
        tags: [...tags],
      };
    });
  });

  if (rows.length !== 12 || Object.keys(colliders).length !== rows.length) {
    throw new Error("Expected exactly twelve base racers with one collider per racer.");
  }
  const masses = rows.map(({ mass }) => mass);
  const massRatio = Math.max(...masses) / Math.min(...masses);
  if (massRatio < 3 || massRatio > 5) {
    throw new Error("Expected the base racer maximum-to-minimum mass ratio to be between 3 and 5.");
  }
  return rows;
}
