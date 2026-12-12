# Feature Spec: 포인트 원장과 보상

## 개요

- **기능 ID**: 261211113244BNPUA4
- **기능명**: point-wallet
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

로그인 유저가 일일 보상과 파산 구제를 받고, 모든 포인트 변동을 원장으로 확인할 수 있다.

## 포함 범위

- 잔액·`point_ledger`를 추가하고 조건부 차감과 원장 기록을 하나의 DB 트랜잭션에서 처리하는 공용 지급·차감 계약을 제공한다.
- 일일 출석 10P와 잔액 0P·진행 중 베팅 없음 조건의 경기 전 1P 지급 규칙을 구현한다. 라운드 연결과 베팅 상태 제공은 베팅 Feature에서 처리한다.

## 작업 경계

베팅, AI 생성비, 우선 출전권, 로열티, 관리자 조정은 각 소유 Feature가 공용 포인트 계약을 사용한다.

## 선행 의존성

- [Google 인증과 권한](../261211113243AVYGEG-google-auth/spec.md)

## 완료 기준

- [ ] 동시 또는 반복 요청에서 일일 보상과 같은 라운드의 구제가 한 번씩 지급된다.
- [ ] 동시 차감으로 잔액이 음수가 되지 않으며 중간 실패 시 잔액과 원장이 함께 롤백된다.

## 스펙에서 확정할 사항

- 일일 보상 기준 시간대와 경계 시각, 경기 전 구제 지급 대상 선정 시점을 확정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-POINT-REWARDS`, `PRD-DATA-SCHEMA`, `PRD-DATA-POINT-LEDGER`, `PRD-POINT-FREE-ONLY`, `PRD-AUTH-ACCESS`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
