import type { PropPose, ReplayData } from "./format";
import type { TrackSettings } from "./track";

export type Elimination = {
  propId: string;
  tick: number;
  lastValidProgressMeters: number;
};

export type RaceRanking = {
  propId: string;
  rank: number;
  eliminatedAtTick: number | null;
  progressMeters: number;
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
