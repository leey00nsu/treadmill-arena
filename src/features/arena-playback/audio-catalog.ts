export {
  announcerGaps, announcerLines, countdownSegments, racerCalls, type AnnouncerClip,
} from "../../shared/announcer/catalog";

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
