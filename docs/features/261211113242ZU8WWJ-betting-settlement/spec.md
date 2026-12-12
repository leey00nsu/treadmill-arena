# Feature Spec: 베팅·배당·정산

## 개요

- **기능 ID**: 261211113242ZU8WWJ
- **기능명**: betting-settlement
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

로그인 유저가 마감 전에 무료 포인트를 걸고 경주 결과에 따른 지급과 내역을 확인한다.

## 포함 범위

- BETTING 동안 퀵 베팅 `1P/5P/10P/ALL-IN`, 프롭 스탯 시트, 포인트 차감, 공개 배당률 SSE를 제공한다.
- 프롭별 5P 가상 시드와 5% 소각 패리뮤추얼 방식으로 정산하고 결과·획득 포인트·경기장 내역을 노출한다. 라운드 취소 시 원장 환불과 상태를 함께 갱신한다.
- 유저별 연승·연패·최다 연승 및 적중률 계산용 데이터를 갱신한다. 경기 전 구제와 현재 라운드 베팅 참여자 집계의 데이터 계약을 연결한다.

## 작업 경계

소셜 실시간 참여자 표시·마이페이지·제작자 로열티는 후속 Feature가 맡는다.

## 선행 의존성

- [포인트 원장과 보상](../261211113244BNPUA4-point-wallet/spec.md)
- [3D 경기장과 동기 재생](../261211113244T9L4XE-arena-playback/spec.md)

## 완료 기준

- [ ] 마감과 겹친 요청은 잔액과 풀을 변경하지 않고, 경주 결과 재처리에도 지급·환불·스트릭 반영이 한 번만 일어난다.
- [ ] 사전에 계산한 시드·배당·정산 사례와 저장된 지급·원장 결과가 일치한다.

## 스펙에서 확정할 사항

- 가상 시드의 배당 표시·실제 정산 반영 범위, 정수 반올림·잔여 포인트, 우승 프롭에 실제 베팅이 없는 경우를 확정한다.
- 한 유저가 같은 라운드에 여러 프롭에 걸 수 있는지와 스트릭·적중률의 집계 단위를 확정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-RACE-CYCLE`, `PRD-POINT-BETTING`, `PRD-POINT-REWARDS`, `PRD-AUTH-ACCESS`, `PRD-UI-ARENA`, `PRD-UI-PROFILE`, `PRD-DATA-SCHEMA`, `PRD-DATA-POINT-LEDGER`, `PRD-POINT-FREE-ONLY`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
