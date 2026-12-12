import baseColliders from "./base-colliders.json";
import { isColliderData } from "./collider";
import { normalizeRacerName } from "./normalize-name";

const manifest = {
  CYLINDER: [
    {
      id: "cola-can",
      name: "콜라 캔",
      mass: 0.55,
      friction: 0.36,
      restitution: 0.4,
      rollingScore: 76,
      stabilityScore: 43,
      tags: ["#잘구름", "#경량"],
    },
    {
      id: "blue-duct-tape",
      name: "청테이프",
      mass: 0.9,
      friction: 0.72,
      restitution: 0.22,
      rollingScore: 69,
      stabilityScore: 60,
      tags: ["#접지력", "#잘구름"],
    },
    {
      id: "instant-noodle-cup",
      name: "컵라면",
      mass: 0.45,
      friction: 0.49,
      restitution: 0.19,
      rollingScore: 48,
      stabilityScore: 52,
      tags: ["#경량", "#변수창출"],
    },
  ],
  ROUND: [
    {
      id: "watermelon",
      name: "수박",
      mass: 1.55,
      friction: 0.43,
      restitution: 0.24,
      rollingScore: 87,
      stabilityScore: 37,
      tags: ["#중량", "#잘구름"],
    },
    {
      id: "tennis-ball",
      name: "테니스공",
      mass: 0.4,
      friction: 0.58,
      restitution: 0.78,
      rollingScore: 95,
      stabilityScore: 22,
      tags: ["#고탄성", "#잘구름"],
    },
    {
      id: "egg",
      name: "달걀",
      mass: 0.5,
      friction: 0.32,
      restitution: 0.31,
      rollingScore: 71,
      stabilityScore: 28,
      tags: ["#경량", "#변수창출"],
    },
  ],
  BOX: [
    {
      id: "brick",
      name: "벽돌",
      mass: 1.6,
      friction: 0.84,
      restitution: 0.1,
      rollingScore: 10,
      stabilityScore: 94,
      tags: ["#초중량탱커", "#접지력"],
    },
    {
      id: "milk-carton",
      name: "우유팩",
      mass: 1.05,
      friction: 0.57,
      restitution: 0.16,
      rollingScore: 22,
      stabilityScore: 72,
      tags: ["#중량", "#안정적"],
    },
    {
      id: "smartphone",
      name: "스마트폰",
      mass: 0.68,
      friction: 0.3,
      restitution: 0.14,
      rollingScore: 9,
      stabilityScore: 91,
      tags: ["#납작형", "#안정적"],
    },
  ],
  IRREGULAR: [
    {
      id: "banana",
      name: "바나나",
      mass: 0.46,
      friction: 0.41,
      restitution: 0.2,
      rollingScore: 35,
      stabilityScore: 33,
      tags: ["#경량", "#변수창출"],
    },
    {
      id: "rubber-duck",
      name: "러버덕",
      mass: 0.63,
      friction: 0.66,
      restitution: 0.56,
      rollingScore: 27,
      stabilityScore: 64,
      tags: ["#탄성", "#접지력"],
    },
    {
      id: "toy-car",
      name: "미니카",
      mass: 0.78,
      friction: 0.39,
      restitution: 0.29,
      rollingScore: 43,
      stabilityScore: 79,
      tags: ["#안정적", "#변수창출"],
    },
  ],
} as const;

const colliders: Readonly<Record<string, unknown>> = baseColliders;

function isGrade(score: number) {
  return Number.isInteger(score) && score >= 0 && score <= 100;
}

export function getBaseRacerSeedRows() {
  const ids = new Set<string>();
  const names = new Set<string>();
  const archetypes = Object.keys(manifest) as (keyof typeof manifest)[];
  const rows = archetypes.flatMap((archetype) => {
    const entries = manifest[archetype];
    if (entries.length !== 3) {
      throw new Error(`Expected three base racers for ${archetype}.`);
    }

    return entries.map(({ id, name, mass, friction, restitution, rollingScore, stabilityScore, tags }) => {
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
        glbUrl: `/racers/base/${id}.glb`,
        thumbnailUrl: `/racers/base/${id}.png`,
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
