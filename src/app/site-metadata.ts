import { BlockList, isIPv4 } from "node:net";
import type { Metadata } from "next";
import { connection } from "next/server";

const pages = {
  "/": {
    title: "Treadmill Arena | 실시간 3D 러닝머신 경주",
    description: "수박, 콜라 캔, 러버덕까지! 빨라지는 러닝머신 위에서 누가 끝까지 버틸까요?",
    image: "/og/home.png",
    racers: "수박, 콜라 캔",
  },
  "/arena": {
    title: "경기장 | Treadmill Arena",
    description: "실시간 3D 경주를 관전하고 무료 포인트로 우승을 예측해 보세요.",
    image: "/og/arena.png",
    racers: "러버덕, 바나나",
  },
  "/racers": {
    title: "레이서 도감 | Treadmill Arena",
    description: "레이서의 무게와 접지력, 최근 전적을 비교하고 나만의 우승 후보를 찾아보세요.",
    image: "/og/racers.png",
    racers: "미니카, 우유팩",
  },
  "/shop": {
    title: "아이템 상점 | Treadmill Arena",
    description: "픽셀 아바타와 칭호를 모아 관중석에서 나만의 개성을 보여주세요.",
    image: "/og/shop.png",
    racers: "콜라 캔, 러버덕",
  },
  "/rankings": {
    title: "유저 랭킹 | Treadmill Arena",
    description: "적중률, 최다 연승, 업적, 응원 순위를 이번 주부터 전체 기간까지 확인하세요.",
    image: "/og/rankings.png",
    racers: "바나나, 수박",
  },
};

type PublicPath = keyof typeof pages;

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) nonPublic.addSubnet(network, prefix);

// IPv6 global unicast is 2000::/3. Exclude special-purpose and documentation blocks.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
nonPublic.addSubnet("2001::", 23, "ipv6");
nonPublic.addSubnet("2001:db8::", 32, "ipv6");
nonPublic.addSubnet("2002::", 16, "ipv6");
nonPublic.addSubnet("3fff::", 20, "ipv6");

function publicHost(host: string) {
  if (isIPv4(host)) return !nonPublic.check(host);
  if (host.startsWith("[")) {
    const ip = host.slice(1, -1);
    return globalV6.check(ip, "ipv6") && !nonPublic.check(ip, "ipv6");
  }
  return host.length <= 253 && host.includes(".") &&
    !/(^|\.)(localhost|local|localdomain|internal|lan|home\.arpa)$/.test(host) &&
    host.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function siteOrigin(value: string | undefined, development: boolean) {
  // Reject credentials, paths and even empty delimiters before URL normalization.
  if (!value || !/^https?:\/\/[^\s\p{Cc}/?#@%\\]+\/?$/iu.test(value) || /:\/?$/.test(value)) return;
  const url = URL.parse(value);
  if (!url || url.port === "0") return;
  const host = url.hostname;
  if (development && url.protocol === "http:" &&
      (host === "localhost" || host === "[::1]" || (isIPv4(host) && host.startsWith("127.")))) {
    return url.origin;
  }
  if (url.protocol === "https:" && publicHost(host)) return url.origin;
}

export function publicMetadata(path: PublicPath, configuredOrigin: string | undefined, development = false): Metadata {
  const { title, description, image, racers } = pages[path];
  const origin = siteOrigin(configuredOrigin, development);
  if (!origin) return { title, description };

  const url = origin + path;
  const card = { url: origin + image, alt: `Treadmill Arena 실시간 3D 레이스 — ${racers}` };
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, type: "website", siteName: "Treadmill Arena", locale: "ko_KR",
      images: [{ ...card, width: 1200, height: 630 }],
    },
    twitter: { title, description, card: "summary_large_image", images: [card] },
  };
}

export async function pageMetadata(path: PublicPath) {
  await connection();
  return publicMetadata(path, process.env.BETTER_AUTH_URL, process.env.NODE_ENV === "development");
}
