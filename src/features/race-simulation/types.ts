import type { ColliderData } from "../../entities/prop/collider.js";
import type { Elimination, RaceRanking } from "./standings.js";
import type { TrackPreset, TrackSettings } from "./track.js";
import type { Position, PropPose, ReplayData, Rotation } from "../../shared/replay/format.js";

export type { Position, PropPose, RaceFrame, Rotation } from "../../shared/replay/format.js";

export type RaceEntrant = {
  id: string;
  colliderData: ColliderData;
  mass: number;
  friction: number;
  restitution: number;
  /** 미터 단위 월드 좌표다. 회전을 생략하면 트랙에 맞춰 배치한다. */
  start?: { position: Position; rotation?: Rotation };
};

export type RaceInput = {
  entrants: readonly RaceEntrant[];
  track: TrackPreset;
  /** 기본 배치의 출발 속도와 동률 판정에 쓰는 부호 없는 32비트 시드다. */
  seed: number;
};

export type PropFall = {
  propId: string;
  startTick: number;
  /** 탈락 순간을 0으로 한 상대 틱이다. 경기 종료 뒤에도 이어진다. */
  samples: (PropPose & { tick: number })[];
};

export type RaceSimulationResult = ReplayData & {
  track: TrackSettings;
  rankings: RaceRanking[];
  eliminations: Elimination[];
  falls: PropFall[];
};
