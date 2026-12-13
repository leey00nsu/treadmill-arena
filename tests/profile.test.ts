import assert from "node:assert/strict";
import { test } from "node:test";
import { drawAlias, isPublicNickname } from "../src/shared/nickname/policy";
import { nicknameChange, nicknameError, publicProfile } from "../src/entities/player-profile/policy";

test("nicknames accept only 2–10 unmodified Hangul syllables, ASCII letters and digits", () => {
  for (const name of ["수박", "Racer12345", "가힣", "01", "AB가9"]) {
    assert.equal(nicknameError(name), undefined, name);
  }
  for (const name of [
    "", "가", "Racer123456", "ㄱㅏ", "K1", "가1", "Ａ1", "수 박", " 수박", "수박 ",
    "R_1", "수박🍉", "수박\n", "R\t1", "R\u200b1", "관객#12345678",
  ]) {
    assert.equal(nicknameError(name), "INVALID_NICKNAME", name);
  }
});

test("reserved names and prohibited words are blocked within a nickname in any case", () => {
  for (const name of ["운영자", "관리자1", "운영진", "ADMIN", "aDmIn2", "Moderator"]) {
    assert.equal(nicknameError(name), "RESERVED_NICKNAME", name);
  }
  for (const name of ["시발", "씨발", "개새끼", "병신", "FUck", "Shit1"]) {
    assert.equal(nicknameError(name), "PROHIBITED_NICKNAME", name);
  }
});

test("public profile copies only the display name and equipped slots", () => {
  const account = {
    nickname: "Racer", avatar: "private", userId: "A", name: "Google", email: "a@example.invalid",
    image: "google.png", points: 42, betWins: 1, history: [], changedAt: new Date(),
  };
  assert.deepEqual(publicProfile(account), { nickname: "Racer", avatar: "default" });
  const equipped = { avatar: "avatar-cap", title: "title-beast", owned: ["avatar-cap"], userId: "A" };
  assert.deepEqual(publicProfile(account, equipped), { nickname: "Racer", avatar: "avatar-cap", title: "title-beast" });
});

test("the 168-hour limit includes case-only changes and excludes exact retries", () => {
  const current = { nickname: "Racer", changedAt: new Date("2026-01-01T00:00:00.000Z") };
  const early = new Date("2026-01-07T23:59:59.000Z");
  const boundary = new Date("2026-01-08T00:00:00.000Z");
  for (const next of ["수박", "racer"]) {
    assert.equal(nicknameChange(current, next, early), "cooldown");
    assert.equal(nicknameChange(current, next, boundary), "allowed");
  }
  assert.equal(nicknameChange(current, "Racer", early), "unchanged");
  assert.equal(nicknameChange(current, "Racer", boundary), "unchanged");
});

test("자동 별칭은 검수된 동물·식물 조합과 세 자리 번호를 쓰며 직접 입력할 수 없다", () => {
  assert.equal(drawAlias(() => 0), "용감한수달#000");
  assert.equal(drawAlias(limit => limit - 1), "졸린민들레#999");
  const stems = new Set<string>();
  for (let a = 0; a < 16; a++) {
    for (let n = 0; n < 16; n++) {
      const draws = [a, n, 27];
      const alias = drawAlias(() => draws.shift()!);
      assert.match(alias, /^[가-힣]{4,6}#027$/);
      assert.doesNotMatch(alias, /운영자|관리자|운영진|시발|씨발|개새끼|병신/);
      assert.equal(nicknameError(alias), "INVALID_NICKNAME");
      assert.ok(isPublicNickname(alias));
      stems.add(alias);
    }
  }
  assert.equal(stems.size, 256);
  for (const alias of ["용감한수달#027", "졸린민들레#508", "관객#01234567", "Racer"]) {
    assert.ok(isPublicNickname(alias));
    assert.equal(publicProfile({ nickname: alias }).nickname, alias);
  }
  for (const invalid of ["운영자수달#027", "수달#027", "용감한수달#00", "졸린민들레#1234", "관객#123"]) {
    assert.equal(isPublicNickname(invalid), false);
  }
});
