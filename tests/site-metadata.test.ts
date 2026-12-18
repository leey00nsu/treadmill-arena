import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { publicMetadata } from "../src/app/site-metadata";

const expected = [
  ["/", "Treadmill Arena | 실시간 3D 러닝머신 경주", "/og/home.png", "수박, 콜라 캔",
    "수박, 콜라 캔, 러버덕까지! 빨라지는 러닝머신 위에서 누가 끝까지 버틸까요?"],
  ["/arena", "경기장 | Treadmill Arena", "/og/arena.png", "러버덕, 바나나",
    "실시간 3D 경주를 관전하고 무료 포인트로 우승을 예측해 보세요."],
  ["/racers", "레이서 도감 | Treadmill Arena", "/og/racers.png", "미니카, 우유팩",
    "레이서의 무게와 접지력, 최근 전적을 비교하고 나만의 우승 후보를 찾아보세요."],
  ["/shop", "아이템 상점 | Treadmill Arena", "/og/shop.png", "콜라 캔, 러버덕",
    "픽셀 아바타와 칭호를 모아 관중석에서 나만의 개성을 보여주세요."],
  ["/rankings", "유저 랭킹 | Treadmill Arena", "/og/rankings.png", "바나나, 수박",
    "적중률, 최다 연승, 업적, 응원 순위를 이번 주부터 전체 기간까지 확인하세요."],
] as const;

function asset(path: string) {
  return readFileSync(new URL(`../public${path}`, import.meta.url));
}

function checkPng(bytes: Buffer, width: number, height: number) {
  assert.equal(bytes.subarray(0, 16).toString("hex"), "89504e470d0a1a0a0000000d49484452");
  assert.equal(bytes.readUInt32BE(16), width);
  assert.equal(bytes.readUInt32BE(20), height);
  assert.equal(bytes.subarray(-8).toString("hex"), "49454e44ae426082");
}

test("the ICO contains 16px and 32px frames and the Apple icon is 180px", () => {
  const ico = asset("/favicon.ico");
  assert.equal(ico.subarray(0, 6).toString("hex"), "000001000200");
  const sizes = [];
  for (const entry of [6, 22]) {
    const size = ico[entry];
    sizes.push(size);
    assert.equal(ico[entry + 1], size);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.ok(offset >= 38 && offset + length <= ico.length);
    checkPng(ico.subarray(offset, offset + length), size, size);
  }
  assert.deepEqual(sizes.sort(), [16, 32]);
  checkPng(asset("/apple-touch-icon.png"), 180, 180);
});

test("all five public cards have distinct 1200×630 PNGs", () => {
  const hashes = new Set<string>();
  for (const [, , file] of expected) {
    const png = asset(file);
    checkPng(png, 1200, 630);
    hashes.add(createHash("sha256").update(png).digest("hex"));
  }
  assert.equal(hashes.size, 5);
});

for (const [path, title, file, racers, description] of expected) {
  test(`${path} has matching canonical, Open Graph and X data for each deployment`, () => {
    for (const origin of ["https://arena.example", "https://play.example:8443"]) {
      const url = origin + path;
      const image = { url: origin + file, alt: "Treadmill Arena 실시간 3D 레이스 — " + racers };
      for (const value of [origin, origin + "/"]) {
        assert.deepEqual(publicMetadata(path, value), {
          title,
          description,
          alternates: { canonical: url },
          openGraph: {
            type: "website", siteName: "Treadmill Arena", locale: "ko_KR", title, description, url,
            images: [{ ...image, width: 1200, height: 630 }],
          },
          twitter: { card: "summary_large_image", title, description, images: [image] },
        });
      }
    }
  });

  test(`${path} retains only title and description without a valid public origin`, () => {
    for (const value of [
      undefined, "", "bad url", "//arena.example", "ftp://arena.example", "http://arena.example",
      "https://arena.example/login", "https://arena.example/..", "https://arena.example//",
      "https://arena.example?user=private", "https://arena.example#token", "https://arena.example?",
      "https://arena.example#", "https://account:password@arena.example", "https://@arena.example",
      "https://arena.example\\private", "https://arena.example\n", "https://arena.example\u0001", "https://broken..example",
      "https://localhost", "https://test.localhost", "https://host.local", "https://intranet",
      "https://localhost.localdomain", "https://home.arpa", "https://host.home.arpa",
      "https://0.0.0.0", "https://127.0.0.1", "https://127.1", "https://2130706433",
      "https://10.0.0.1", "https://172.31.255.255", "https://192.168.1.10", "https://169.254.169.254",
      "https://[::1]", "https://[::ffff:127.0.0.1]", "https://[fc00::1]", "https://[fe80::1]",
    ]) {
      assert.deepEqual(publicMetadata(path, value), { title, description }, String(value));
    }
  });
}

test("HTTP is restricted to loopback development origins", () => {
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:4000", "http://[::1]"]) {
    assert.equal(publicMetadata("/shop", origin).alternates, undefined);
    assert.equal(publicMetadata("/shop", origin, true).alternates?.canonical, origin + "/shop");
  }
  assert.equal(publicMetadata("/shop", "http://arena.example", true).alternates, undefined);
  assert.equal(publicMetadata("/shop", "http://192.168.0.2", true).alternates, undefined);
});
