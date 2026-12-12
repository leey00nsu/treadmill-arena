# Feature Spec: 자동 라운드와 경기 SSE

## 개요

- **기능 ID**: 261211113245AVRQR6
- **기능명**: race-lifecycle
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

관전자가 언제 접속하든 현재 라운드, 트랙, 경주 시작 시각을 알 수 있다.

## 포함 범위

- `races`·`race_entries`를 관리하고 8~10종 프롭과 무작위 트랙 조건을 베팅 개시 시 공개한다.
- PRD의 페이즈 전환과 서버 시각을 관리하고 LOCKED에서 시뮬레이션을 호출해 리플레이를 S3 호환 스토리지/CDN에 게시한다.
- 경기 상태 SSE와 초기/재연결 스냅샷을 노출한다. 종료 시 순위·탈락·우승과 프롭 전적을 한 번 확정하고 정산·로열티 연결 지점을 제공한다.

## 작업 경계

베팅·정산과 접속자 집계는 해당 Feature에서 라운드 및 SSE에 연결한다.

## 선행 의존성

- [Rapier 물리와 리플레이](../261211113244QBCZNS-race-simulation/spec.md)

## 완료 기준

- [ ] 연속 라운드에서 BETTING → LOCKED → RACING → RESULT로 전환하고 후속 라운드를 시작한다. UI의 RESULT 구간과 DB의 `FINISHED` 상태가 일관된다.
- [ ] 재시작 또는 중복 실행에도 한 라운드의 결과·전적이 중복 반영되지 않고, 중간 입장 및 재연결 시 현재 상태에 합류한다.

## 스펙에서 확정할 사항

- 시뮬레이션·업로드 실패 시 재시도 기준, 라운드 취소·다음 라운드 전환 조건, 베팅 환불 연계 계약을 결정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-STACK`, `PRD-ARCH-REPLAY`, `PRD-RACE-CYCLE`, `PRD-PROP-CATALOG`, `PRD-TRACK-CONDITIONS`, `PRD-DATA-SCHEMA`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
