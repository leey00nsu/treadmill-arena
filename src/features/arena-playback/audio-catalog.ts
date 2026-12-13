// Durations, gaps and loop points are in decoded Web Audio seconds.
function voice(id: string, text: string, duration: number) {
  return { id, text, duration, url: `/pixel/audio/announcer/${id}.mp3` } as const;
}

export type AnnouncerClip = ReturnType<typeof voice>;

function racer(id: string, name: string, normal: number, win: number) {
  return [id, {
    normal: voice(`normal-${id}`, `${name}!`, normal),
    win: voice(`win-${id}`, `${name}!!`, win),
  }] as const;
}

export const racerCalls: ReadonlyMap<string, { normal: AnnouncerClip; win: AnnouncerClip }> = new Map([
  racer("watermelon", "수박", 0.75, 0.82),
  racer("cola-can", "콜라 캔", 0.96, 1.07),
  racer("blue-duct-tape", "청테이프", 0.810862, 1.05),
  racer("instant-noodle-cup", "컵라면", 0.84, 1.01),
  racer("tennis-ball", "테니스공", 0.87, 1.02),
  racer("egg", "달걀", 0.74, 0.82),
  racer("brick", "벽돌", 0.72, 0.84),
  racer("milk-carton", "우유팩", 0.83, 0.97),
  racer("smartphone", "스마트폰", 0.98, 1.08),
  racer("banana", "바나나", 0.84, 1.01),
  racer("rubber-duck", "러버덕", 0.94, 1.06),
  racer("toy-car", "미니카", 0.79, 0.91),
]);

export const announcerLines = {
  bettingOpen: [
    voice("open-1", "자, 다음 경기 준비됐습니다!", 2.11),
    voice("open-2", "이번 경기의 주인공은 과연 누가 될까요?", 2.8),
    voice("open-3", "여러분의 원픽은 누구?!", 1.66),
    voice("open-4", "자, 베팅 시작합니다!", 1.87),
  ],
  tenSecondsLeft: [
    voice("last-1", "베팅 마감 십 초 전!", 1.694082),
    voice("last-2", "곧 베팅이 마감됩니다!", 1.620658),
    voice("last-3", "마지막 선택의 시간!", 1.69),
  ],
  bettingClosed: [voice("start-1", "베팅 마감!", 1.18)],
  countdown: [voice("start-2", "쓰리! 투! 원! 고!!", 2.91)],
  raceStart: [
    voice("start-3", "자, 출발!!", 1.26),
    voice("start-4", "레이스 스타트!!", 1.37),
  ],
  impact: [
    voice("hit-1", "오오! 강하게 부딪혔어요!", 2.41),
    voice("hit-2", "아이고! 제대로 받았는데요?!", 2.13),
    voice("hit-3", "이거 완전히 난장판인데요!", 2.02),
    voice("hit-4", "와, 이걸 버티네요?!", 1.88),
  ],
  elimination: [
    voice("out-1", "아웃!!", 0.79),
    voice("out-2", "결국 버티지 못합니다!", 1.76),
    voice("out-3", "그대로 떨어지네요!", 1.51),
    voice("out-4", "여기까지입니다!", 1.13),
    voice("out-5", "아쉽게 탈락!", 1.35),
    voice("out-6", "장외로 밀려납니다!", 1.55),
    voice("out-7", "안녕히 가세요~!", 1.2),
    voice("out-8", "먼저 퇴근하네요!", 2.01),
  ],
  doubleElimination: [voice("multi-1", "둘 다 동시에 아웃!!", 1.72)],
  multiElimination: [
    voice("multi-2", "어어, 우수수 떨어지는데요?!", 2.1),
    voice("multi-3", "순식간에 정리됐어요!", 1.66),
    voice("multi-4", "이게 무슨 일이죠?!", 1.27),
    voice("multi-5", "완전 아수라장이에요!", 1.92),
  ],
  finalThree: [voice("late-1", "이제 딱 셋 남았어요!", 1.83)],
  finalTwo: [voice("late-2", "자, 이제 단둘입니다!", 1.91)],
  atmosphere: [
    voice("late-3", "누가 먼저 떨어질까요?!", 1.57),
    voice("late-4", "끝까지 알 수 없어요!", 1.54),
    voice("late-5", "아직도 버티고 있는데요?!", 1.65),
  ],
  acceleration: [voice("late-6", "속도가 점점 빨라져요!", 1.82)],
  overtime: [
    voice("extra-1", "오버타임 돌입!!", 1.31),
    voice("extra-2", "이제부턴 진짜 한순간이에요!", 2.23),
    voice("extra-3", "끝장을 봐야죠!", 1.29),
  ],
  winnerIntro: [
    voice("intro-1", "이번 경기의 우승은...", 1.54),
    voice("intro-2", "최후의 생존자!", 1.27),
    voice("intro-3", "끝까지 살아남은!", 1.34),
    voice("intro-4", "오늘의 챔피언!", 1.29),
  ],
  winnerEnd: [
    voice("end-1", "축하합니다!!", 1.05),
    voice("end-2", "정말 대단한 경기였어요!", 2.06),
    voice("end-3", "기적 같은 승리네요!!", 1.57),
    voice("end-4", "완벽한 승리! 압도적이었어요!", 2.63),
  ],
} as const;

export const announcerGaps = { afterIntro: 0.18, afterName: 0.055 } as const;

// Each cue shares one buffer. Its start time is determined separately by the race clock.
export const countdownSegments = [
  { cue: "three", offset: 0, duration: 0.61 },
  { cue: "two", offset: 0.61, duration: 0.68 },
  { cue: "one", offset: 1.29, duration: 0.72 },
  { cue: "go", offset: 2.01, duration: 0.9 },
] as const;

export const arenaBgm = {
  waiting: {
    id: "coin-flip-club",
    title: "Coin Flip Club",
    url: "/pixel/audio/bgm/coin-flip-club.mp3",
    gain: 0.6531,
    duration: 60.029388,
    // Keep a 60 s period and join near zero on both stereo channels.
    loopStart: 0.00644,
    loopEnd: 60.00644,
  },
  racing: {
    id: "last-one-rolling",
    title: "Last One Rolling",
    url: "/pixel/audio/bgm/last-one-rolling.mp3",
    gain: 0.7244,
    duration: 60.029388,
    // The track fades to silence before the end of the MP3.
    loopStart: 0,
    loopEnd: 59.7,
  },
  victory: {
    id: "gold-cartridge",
    title: "Gold Cartridge",
    url: "/pixel/audio/bgm/gold-cartridge.mp3",
    gain: 0.631,
    duration: 15.046531,
  },
} as const;
