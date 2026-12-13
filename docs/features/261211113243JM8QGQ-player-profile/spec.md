# Feature Spec: 유저 프로필·닉네임과 전적

## 개요

- **기능 ID**: 261211113243JM8QGQ
- **기능명**: player-profile
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

로그인 유저가 공개 닉네임을 관리하고 자신의 잔액, 베팅 성과와 포인트 증감 이유를 확인한다.

## 포함 범위

- `/me`에 잔액, 현재 연승·연패, 최다 연승, 적중률과 포인트 입출금 원장을 제공한다.
- 계정 메뉴에서 진입한다. 비로그인은 로그인 모달로 안내한다. 공개 닉네임 설정·수정, 미설정 기본 별칭과 기본 픽셀 외형을 제공한다.

## 작업 경계

상점·보관함·업적·후원 계약 이력은 해당 기능 출시 시 연결한다. 공개 별칭은 Google 계정과 분리한다. 닉네임 길이·중복·금칙어·변경 정책은 스펙에서 결정한다.

## 선행 의존성

- [Google 인증과 권한](../261211113243AVYGEG-google-auth/spec.md)
- [지갑과 보상](../261211113244BNPUA4-point-wallet/spec.md)
- [베팅·배당·정산](../261211113242ZU8WWJ-betting-settlement/spec.md)

## 완료 기준

- [ ] 공개 응답에 Google 이름·사진·이메일이나 내부 식별자가 없고 닉네임 변경과 미설정 처리가 일관된다.
- [ ] 승·패·취소·베팅 기록 없음 사례에서 `/me`가 확정된 데이터와 일치한다.
- [ ] 다른 유저의 원장이나 정보가 노출되지 않으며 멀티페이지 조회에서 항목이 중복되지 않는다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-PUBLIC-PROFILE`, `PRD-AUTH-ACCESS`, `PRD-POINT-REWARDS`, `PRD-UI-PROFILE`, `PRD-DATA-POINT-LEDGER`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
