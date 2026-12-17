import type { ColliderData } from "../../entities/racer/collider.js";
import type { TrackPreset, TrackSettings } from "../../shared/replay/track";
import type { Position, Rotation } from "../../shared/replay/format.js";

export type { RacerFall, RaceSimulationResult } from "../../shared/replay/result";
export type { Position, RacerPose, RaceFrame, Rotation } from "../../shared/replay/format.js";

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
  /** 편성된 경기는 저장된 설정을 사용한다. */
  trackConfig?: TrackSettings;
  /** 기본 배치의 출발 속도와 동률 판정에 쓰는 부호 없는 32비트 시드다. */
  seed: number;
  /** 검증된 로컬 실행기가 해당 경기의 준비 해시에만 포함한다. */
  localScenario?: "cancel" | "allOut";
};
