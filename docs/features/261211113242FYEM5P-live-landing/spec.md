# Feature Spec: 실시간 랜딩

## 개요

- **기능 ID**: 261211113242FYEM5P
- **기능명**: live-landing
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

첫 방문자가 라이브 경주와 참여 규모를 보고 경기장으로 이동할 수 있다.

## 포함 범위

- `/`에 실시간 3D 히어로, 관전자 수, 경기장 입장 CTA, 게임 방법 3단계 요약을 제공한다.
- 경기장과 같은 리플레이 및 라이브 지표를 사용한다.

## 작업 경계

베팅과 응원 조작은 `/arena`에서 제공한다.

## 선행 의존성

- [라이브 지표와 원클릭 응원](../261211113244QLUEZB-live-engagement/spec.md)

## 완료 기준

- [ ] 비로그인 방문자가 실시간 장면과 관전자 수를 보고 CTA로 `/arena`에 이동할 수 있다.
- [ ] 경주 단계가 바뀌거나 관전 연결이 다시 붙어도 랜딩이 현재 라운드를 표시한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-AUTH-ACCESS`, `PRD-UI-LANDING`, `PRD-ARCH-REPLAY`, `PRD-LIVE-ENGAGEMENT`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
