import type { CollisionRow } from "./collisions";
import type { RacerPose, ReplayData } from "./format";
import type { TrackSettings } from "./track";

export type Elimination = {
  racerId: string;
  tick: number;
  lastValidProgressMeters: number;
};

export type RaceRanking = {
  racerId: string;
  rank: number;
  eliminatedAtTick: number | null;
  progressMeters: number;
};

export type RacerFall = {
  racerId: string;
  startTick: number;
  /** 탈락 순간을 0으로 한 상대 틱이다. 경기 종료 뒤에도 이어진다. */
  samples: (RacerPose & { tick: number })[];
};

export type RaceSimulationResult = ReplayData & {
  track: TrackSettings;
  rankings: RaceRanking[];
  eliminations: Elimination[];
  falls: RacerFall[];
  collisions?: CollisionRow[];
};
