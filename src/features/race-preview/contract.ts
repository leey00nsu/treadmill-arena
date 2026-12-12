import type { ColliderData } from "@/entities/racer/collider";
import type { RaceOutput } from "@/features/race-simulation/server";
import type { TrackPreset } from "@/features/race-simulation/track";

export const trackNames = {
  STANDARD: "기본 트랙",
  STEEP_INCLINE: "급경사",
  HIGH_SPEED: "고속",
  BRAWL: "난투",
  SLIPPERY: "미끄러운 트랙",
} satisfies Record<TrackPreset, string>;

export type PreviewOptions = {
  track: TrackPreset;
  layout: "default" | "overtime";
};

export type PreviewModel = {
  id: string;
  name: string;
  glbUrl: string;
  thumbnailUrl: string;
  colliderData: ColliderData;
};

export type PreviewResponse = {
  result: RaceOutput["result"];
  models: PreviewModel[];
  replayGzipBase64: string;
};
