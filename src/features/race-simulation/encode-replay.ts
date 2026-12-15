import { gzipSync } from "node:zlib";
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
  MAX_ID_BYTES,
  POSE_CHANNELS,
  POSITION_SCALE,
  type RacerPose,
  type ReplayData,
  ROTATION_SCALE,
  rotationSign,
  VERSION,
} from "../../shared/replay/format.js";
import { raceTiming } from "../../shared/replay/timing.js";

function quantize(value: number, scale: number, min: number, max: number): number {
  if (!Number.isFinite(value) || value < min / scale || value > max / scale) {
    throw new RangeError("Replay value outside quantization range.");
  }
  return Math.round(value * scale);
}

function writePose(sample: Int16Array, offset: number, { position, rotation }: RacerPose) {
  sample[offset] = quantize(position.x, POSITION_SCALE, -32768, 32767);
  sample[offset + 1] = quantize(position.y, POSITION_SCALE, -32768, 32767);
  sample[offset + 2] = quantize(position.z, POSITION_SCALE, -32768, 32767);

  const values = [rotation.x, rotation.y, rotation.z, rotation.w];
  const scale = Math.max(...values.map(Math.abs));
  if (!values.every(Number.isFinite) || scale === 0) throw new Error("Invalid replay rotation.");
  // 아주 크거나 작은 입력도 정규화할 수 있도록 먼저 가장 큰 성분으로 나눈다.
  const scaled = values.map((value) => value / scale);
  const length = Math.hypot(...scaled);
  const [x, y, z, w] = scaled.map((value) => Math.sign(value) * Math.round(Math.abs(value) / length * ROTATION_SCALE));
  const sign = rotationSign(x, y, z, w);
  sample[offset + 3] = sign * x;
  sample[offset + 4] = sign * y;
  sample[offset + 5] = sign * z;
  sample[offset + 6] = sign * w;
}

export function encodeReplay(replay: ReplayData): Uint8Array<ArrayBuffer> {
  const { racerIds, frames, endTick } = replay;
  const timing = raceTiming(endTick, replay.overtimePlaybackRate);
  if (replay.ticksPerSecond !== timing.ticksPerSecond || replay.frameIntervalTicks !== timing.frameIntervalTicks
    || replay.overtimeStartTick !== timing.overtimeStartTick || replay.overtimePlaybackRate !== timing.overtimePlaybackRate
    || frames.length !== frameCountFor(endTick)) {
    throw new Error("Invalid replay timeline.");
  }
  checkRacerCount(racerIds.length);
  checkRacerIds(racerIds);
  const encoder = new TextEncoder();
  const ids = racerIds.map((id) => encoder.encode(id));
  if (ids.some((id) => id.length > MAX_ID_BYTES)) throw new Error("Replay racer ID too long.");
  const idBytes = ids.reduce((total, id) => total + 1 + id.length, 0);
  const channels = channelCount(ids.length);
  const bytes = new Uint8Array(HEADER_BYTES + idBytes + frames.length * channels * 2);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint8(4, timing.overtimePlaybackRate === 2 ? VERSION : LEGACY_VERSION);
  view.setUint8(5, ids.length);
  view.setUint8(6, timing.ticksPerSecond);
  view.setUint8(7, timing.frameIntervalTicks);
  view.setUint16(8, endTick, true);
  view.setUint16(10, frames.length, true);
  view.setUint16(12, timing.overtimeStartTick ?? 0, true);
  view.setUint16(14, timing.overtimePlaybackRate, true);

  let offset = HEADER_BYTES;
  for (const id of ids) {
    bytes[offset++] = id.length;
    bytes.set(id, offset);
    offset += id.length;
  }
  const previous = new Int16Array(channels);
  const sample = new Int16Array(channels);
  for (const [index, frame] of frames.entries()) {
    if (frame.tick !== Math.min(index * timing.frameIntervalTicks, endTick) || frame.poses.length !== ids.length) {
      throw new Error("Invalid replay frame.");
    }
    sample[0] = quantize(frame.beltSpeedMetersPerSecond, HUD_SCALE, 0, 65535);
    sample[1] = quantize(frame.inclineDegrees, HUD_SCALE, 0, 65535);
    for (const [racer, pose] of frame.poses.entries()) {
      writePose(sample, HUD_CHANNELS + racer * POSE_CHANNELS, pose);
    }
    // 채널마다 하위·상위 바이트를 시간순으로 모아 연속된 작은 변화와 정지 구간을 압축한다.
    for (let channel = 0; channel < channels; channel++) {
      const delta = (sample[channel] - previous[channel]) & 0xffff;
      const low = offset + channel * 2 * frames.length + index;
      bytes[low] = delta & 0xff;
      bytes[low + frames.length] = delta >>> 8;
    }
    previous.set(sample);
  }
  return bytes;
}

export function encodeReplayGzip(replay: ReplayData): Uint8Array<ArrayBuffer> {
  // 워커가 버퍼 전체를 전송하므로 zlib이 반환한 뷰의 사용 영역만 복사한다.
  return new Uint8Array(gzipSync(encodeReplay(replay)));
}
