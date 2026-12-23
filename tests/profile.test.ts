import assert from "node:assert/strict";
import { test } from "node:test";
import { drawAliasStem, isPublicNickname } from "../src/shared/nickname/policy";
import { nicknameChange, nicknameError, profileChange, publicProfile } from "../src/entities/player-profile/policy";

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

test("프로필 변경은 닉네임 또는 통합 공개 값 하나만 받는다", () => {
  for (const value of [false, true]) {
    const setting = { rankingsPublic: value };
    assert.deepEqual(profileChange(setting), setting);
    for (const key of ["bettingProfitPublic", "holdingsPublic"]) {
      assert.equal(profileChange({ [key]: value }), undefined);
      assert.equal(profileChange({ ...setting, [key]: value }), undefined);
    }
  }
  assert.deepEqual(profileChange({ nickname: "Racer" }), { nickname: "Racer" });
  assert.equal(profileChange({ nickname: "Racer", rankingsPublic: false }), undefined);
});

test("public profile copies only the display name and equipped slots", () => {
  const account = {
    nickname: "Racer", avatar: "private", userId: "A", name: "Google", email: "a@example.invalid",
    rankingsPublic: true, bettingProfitPublic: true, holdingsPublic: true,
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

test("자동 별칭은 검수된 256개 조합에서 형용사와 동식물만 추첨한다", () => {
  assert.equal(drawAliasStem(() => 0), "용감한수달");
  assert.equal(drawAliasStem(limit => limit - 1), "졸린민들레");
  const stems = new Set<string>();
  for (let a = 0; a < 16; a++) {
    for (let n = 0; n < 16; n++) {
      const draws = [a, n];
      const stem = drawAliasStem(limit => {
        assert.equal(limit, 16);
        return draws.shift()!;
      });
      assert.match(stem, /^[가-힣]{4,6}$/);
      assert.doesNotMatch(stem, /운영자|관리자|운영진|시발|씨발|개새끼|병신/);
      assert.ok(isPublicNickname(stem + "#001"));
      assert.ok(isPublicNickname(stem + "#1000"));
      stems.add(stem);
    }
  }
  assert.equal(stems.size, 256);
});

test("기존 별칭과 네 자리 이상 순번은 공개할 수 있지만 직접 설정할 수 없다", () => {
  for (const alias of [
    "용감한수달#000", "용감한수달#027", "졸린민들레#999", "용감한다람쥐#1000",
    "졸린민들레#1234", "용감한장미#10000", "관객#01234567",
  ]) {
    assert.ok(isPublicNickname(alias), alias);
    assert.equal(publicProfile({ nickname: alias }).nickname, alias);
    assert.equal(nicknameError(alias), "INVALID_NICKNAME", alias);
  }
  assert.ok(isPublicNickname("Racer"));
  for (const invalid of [
    "운영자수달#027", "시발수달#1000", "수달#027", "용감한수달#01", "용감한수달#0001",
    "용감한수달#0000", "용감한수달#01000", "다른수달#1000", "관객#123", "관객#123456789",
  ]) {
    assert.equal(isPublicNickname(invalid), false, invalid);
  }
});
