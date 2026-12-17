import { raceTime } from "../../shared/replay/timing";
import type { ClockAction, RaceClock } from "../../shared/local-dev/clock";
import { EditError } from "./editor";

type Round = {
  id: string; close: Date; end: Date | null; start: Date | null;
  ready: boolean; failed?: boolean; status: string;
};

const hour = 3_600_000;
const kst = 9 * hour;

export function jumpTarget(op: ClockAction["op"], now: number) {
  if (op === "hour") return now + hour;
  if (op === "day") return now + 24 * hour;
  if (op === "week") return now + 7 * 24 * hour;
  if (op === "month") {
    const date = new Date(now + kst);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - kst;
  }
}

export function changeClock(clock: RaceClock, round: Round, realMs: number, command: ClockAction): RaceClock & { targetMs?: number } {
  if (command.raceId !== round.id || command.version !== clock.version || clock.advancing || clock.resetting) {
    throw new EditError("경기나 시계가 변경됐습니다. 현재 상태를 확인하세요.");
  }
  const now = raceTime(clock, realMs);
  const next = { ...clock, version: clock.version + 1, realMs, raceMs: now };
  const { op } = command;
  if (op === "pause") next.rate = 0;
  if (op === "resume") next.rate = clock.speed;
  if (op === "normal" || op === "double") {
    next.speed = op === "normal" ? 1 : 2;
    if (clock.rate) next.rate = next.speed;
  }
  if (op === "end") {
    next.rate = next.speed = 1;
  }
  const targetMs = jumpTarget(op, now);
  if (targetMs !== undefined) {
    if (round.status === "BETTING" && now < +round.close && !round.ready && !round.failed) {
      throw new EditError("경기 계산이 아직 끝나지 않았습니다. 준비 후 다시 시도하세요.");
    }
    // Close through the ordinary runner. Publication still has its real I/O budget.
    if (round.status === "BETTING") next.raceMs = Math.max(now, +round.close);
    return { ...next, advancing: true, targetMs };
  }
  if (op === "ten" || op === "close") {
    const target = +round.close - (op === "ten" ? 10_000 : 0);
    if (round.status !== "BETTING" || target <= now) throw new EditError("이미 지난 시점으로 이동할 수 없습니다.");
    if (!round.ready) throw new EditError("경기 계산이 아직 끝나지 않았습니다. 준비 후 다시 시도하세요.");
    next.raceMs = target;
  }
  if (op === "next" || op === "result") {
    const terminal = round.status === "FINISHED" || round.status === "CANCELLED";
    if (!terminal && (!round.start || !round.end)) {
      throw new EditError("마감 후 리플레이 게시가 끝나야 이동할 수 있습니다.");
    }
    if (op === "result") {
      if (!round.end || terminal || now >= +round.end - 1000) throw new EditError("결과 1초 전을 지났습니다.");
      next.raceMs = +round.end - 1000;
    } else {
      // The runner owns start, finish, settlement and scheduling, including
      // when an explicit step is requested while time is frozen.
      next.advancing = true;
    }
  }
  return next;
}
