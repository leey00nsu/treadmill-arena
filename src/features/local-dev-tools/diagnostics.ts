import { observePlayback } from "../../shared/local-dev/telemetry";

export const limit = 500;
export const categories = {
  request: "요청", success: "성공", rejected: "거절·실패", sse: "SSE", clock: "시차",
  replay: "재생", audio: "음향", fps: "FPS",
};
export type Category = keyof typeof categories;
export type Entry = { id: number; at: number; category: Category; message: string };

export function createLog() {
  let sequence = Date.now() * 1000;
  let cursor = 0;
  let entries: Entry[] = [];

  function add(category: Category, message: string) {
    entries = [{ id: ++sequence, at: Date.now(), category, message }, ...entries.slice(0, limit - 1)];
  }

  return {
    add,
    after: (id: number) => entries.filter(event => event.id > id),
    cursor: () => cursor,
    // Use negative ids for imported rows so local samples never collide.
    merge(events: Entry[]) {
      const incoming = events.filter(event => event.id > cursor);
      if (!incoming.length) return;
      cursor = incoming[0].id;
      entries = [...incoming.map(event => ({ ...event, id: -event.id })), ...entries]
        .sort((a, b) => b.at - a.at).slice(0, limit);
    },
    snapshot: () => entries,
  };
}

export type EventLog = ReturnType<typeof createLog>;

const signals = {
  connect: ["sse", "연결 시도"], receive: ["sse", "경기 수신"], retry: ["sse", "연결 오류 · 재시도"],
  disconnect: ["sse", "연결 종료"], loading: ["replay", "리플레이 요청"], ready: ["replay", "재생 준비 완료"],
  error: ["replay", "리플레이 수신·검증 실패"], music: ["audio", "배경 음악 시작"],
  speech: ["audio", "중계 음성 시작"], mute: ["audio", "재생 중단"], audioError: ["audio", "음원 로드·재생 실패"],
} as const;

export function recordPlayback(log: EventLog) {
  let start: number | undefined;
  let frames = 0;
  return observePlayback((signal, value) => {
    if (signal === "frame") {
      if (value === undefined || !Number.isFinite(value)) return;
      if (start === undefined || value < start) {
        start = value;
        frames = 0;
        return;
      }
      frames++;
      if (value - start >= 1000) {
        log.add("fps", Math.round(frames * 1000 / (value - start)) + " FPS");
        start = value;
        frames = 0;
      }
    } else if (signal === "offset") {
      if (value !== undefined && Number.isFinite(value)) log.add("clock", "서버 − 브라우저 " + Math.round(value) + " ms");
    } else {
      if (signal === "disconnect") start = undefined;
      const [category, message] = signals[signal];
      log.add(category, message);
    }
  });
}
