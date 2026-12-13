# Feature Spec: 라이브 지표와 원클릭 응원

## 개요

- **기능 ID**: 261211113244QLUEZB
- **기능명**: live-engagement
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

관전자가 현재 참여 규모를 보고 달리는 프롭에게 한 번의 클릭으로 응원한다.

## 포함 범위

- 현재 SSE 연결 기반 관전자 수와 라운드별 베팅 참여자 수를 공개한다.
- 정해진 문구의 프롭 응원, 유저당 3~5초 쿨타임, 동시 응원 콤보를 제공한다. `/arena`에 응원 조작과 2~3초 팝업을 연결한다.

## 작업 경계

`/`의 관전자 수 배지는 랜딩이 같은 지표를 사용한다.

## 선행 의존성

- [베팅·배당·정산](../261211113242ZU8WWJ-betting-settlement/spec.md)

## 완료 기준

- [ ] 접속·종료·재연결과 새 라운드 전환에 맞춰 두 참여 지표가 갱신된다.
- [ ] 허용된 응원이 여러 관전자 화면에 나타났다가 사라지고, 쿨타임 내 재요청과 동시 콤보가 각각 검증된다.

## 스펙에서 확정할 사항

- 비로그인 관전자의 응원 허용 여부와 쿨타임 식별 방식, 재연결·다중 탭의 관전자 집계 기준을 확정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-LIVE-ENGAGEMENT`, `PRD-UI-ARENA`, `PRD-RACE-CYCLE`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
