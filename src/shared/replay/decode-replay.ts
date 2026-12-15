import {
  checkRacerCount,
  checkRacerIds,
  channelCount,
  frameCountFor,
  HEADER_BYTES,
  HUD_CHANNELS,
  HUD_SCALE,
  LEGACY_VERSION,
  MAGIC,
  MAX_REPLAY_BYTES,
  POSE_CHANNELS,
  POSITION_SCALE,
  type RacerPose,
  type RaceFrame,
  type ReplayData,
  ROTATION_SCALE,
  rotationSign,
  VERSION,
} from "./format";
import { raceTiming } from "./timing";

function readPose(sample: Int16Array, offset: number): RacerPose {
  const x = sample[offset + 3];
  const y = sample[offset + 4];
  const z = sample[offset + 5];
  const w = sample[offset + 6];
  const length = Math.hypot(x, y, z, w);
  // 네 성분의 반올림 오차는 각각 최대 0.5이므로 길이 오차는 최대 1이다.
  if (Math.abs(length - ROTATION_SCALE) > 1 || rotationSign(x, y, z, w) !== 1
    || Math.max(Math.abs(x), Math.abs(y), Math.abs(z), Math.abs(w)) > ROTATION_SCALE) {
    throw new Error("Invalid replay rotation.");
  }
  return {
    position: {
      x: sample[offset] / POSITION_SCALE,
      y: sample[offset + 1] / POSITION_SCALE,
      z: sample[offset + 2] / POSITION_SCALE,
    },
    rotation: { x: x / length, y: y / length, z: z / length, w: w / length },
  };
}

export function decodeReplay(bytes: Uint8Array): ReplayData {
  if (bytes.length < HEADER_BYTES || bytes.length > MAX_REPLAY_BYTES) {
    throw new RangeError("Invalid replay size.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(4);
  if (view.getUint32(0, true) !== MAGIC || (version !== VERSION && version !== LEGACY_VERSION)) {
    throw new Error("Invalid replay signature or version.");
  }
  const racerCount = view.getUint8(5);
  checkRacerCount(racerCount);
  const timing = raceTiming(view.getUint16(8, true), version === VERSION ? 2 : 3);
  const frameCount = view.getUint16(10, true);
  if (view.getUint8(6) !== timing.ticksPerSecond || view.getUint8(7) !== timing.frameIntervalTicks
    || frameCount !== frameCountFor(timing.endTick) || view.getUint16(12, true) !== (timing.overtimeStartTick ?? 0)
    || view.getUint16(14, true) !== timing.overtimePlaybackRate) {
    throw new Error("Invalid replay timeline.");
  }

  const channels = channelCount(racerCount);
  const framesStart = bytes.length - frameCount * channels * 2;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const racerIds: string[] = [];
  let offset = HEADER_BYTES;
  for (let index = 0; index < racerCount; index++) {
    const length = bytes[offset++];
    if (!length || offset + length > framesStart) throw new Error("Invalid replay racer ID length.");
    racerIds.push(decoder.decode(bytes.subarray(offset, offset + length)));
    offset += length;
  }
  checkRacerIds(racerIds);
  if (offset !== framesStart) throw new Error("Invalid replay length.");

  const frames: RaceFrame[] = [];
  const sample = new Int16Array(channels);
  for (let index = 0; index < frameCount; index++) {
    // Int16Array에 누적해 16비트 경계를 넘는 차이도 원래 값으로 복원한다.
    for (let channel = 0; channel < channels; channel++) {
      const low = framesStart + channel * 2 * frameCount + index;
      sample[channel] += bytes[low] | (bytes[low + frameCount] << 8);
    }
    const poses: RacerPose[] = [];
    for (let racer = 0; racer < racerCount; racer++) {
      poses.push(readPose(sample, HUD_CHANNELS + racer * POSE_CHANNELS));
    }
    frames.push({
      tick: Math.min(index * timing.frameIntervalTicks, timing.endTick),
      beltSpeedMetersPerSecond: (sample[0] & 0xffff) / HUD_SCALE,
      inclineDegrees: (sample[1] & 0xffff) / HUD_SCALE,
      poses,
    });
  }
  return { ...timing, racerIds, frames };
}

export async function decodeReplayGzip(bytes: Uint8Array): Promise<ReplayData> {
  // 비압축 블록과 Gzip 헤더·트레일러에 필요한 여유만 허용한다.
  if (bytes.length < 18 || bytes.length > MAX_REPLAY_BYTES + 1024) {
    throw new RangeError("Invalid compressed replay size.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const expectedSize = view.getUint32(bytes.length - 4, true);
  if (expectedSize > MAX_REPLAY_BYTES) throw new RangeError("Replay exceeds decompression limit.");

  // 트레일러의 크기는 위조될 수 있으므로 실제 출력도 청크마다 제한한다.
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const output = new Uint8Array(MAX_REPLAY_BYTES);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > MAX_REPLAY_BYTES) {
        await reader.cancel();
        throw new RangeError("Replay exceeds decompression limit.");
      }
      output.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== expectedSize) throw new Error("Invalid decompressed replay length.");
  return decodeReplay(output.subarray(0, offset));
}
