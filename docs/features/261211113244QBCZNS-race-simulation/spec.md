# Feature Spec: Rapier 물리와 리플레이

## 개요

- **기능 ID**: 261211113244QBCZNS
- **기능명**: race-simulation
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

서버에서 한 번 확정한 경주 결과를 모든 관전자가 같은 리플레이로 볼 수 있다.

## 포함 범위

- 5종 트랙의 속도·경사·폭·마찰 설정을 정의하고 Node.js Worker Thread에서 Rapier3D 60Hz 경주를 계산한다.
- 순위·우승·탈락 시각 및 속도·경사 HUD 데이터를 만들고, 클라이언트용 20Hz `Int16` 리플레이 포맷과 Gzip 인코딩·디코딩 계약을 제공한다.

## 작업 경계

라운드 시작·파일 게시와 Three.js 재생은 후속 Feature가 맡는다.

## 선행 의존성

- [기본 프롭 카탈로그](../261211113243F6DUMR-prop-catalog/spec.md)

## 완료 기준

- [ ] 고정 검증 입력을 5종 트랙에 적용해 유효한 순위·탈락 데이터와 디코딩 가능한 프레임을 얻는다.
- [ ] 대표 8~10종 경주에서 시뮬레이션 0.2~0.5초와 Gzip 40~70KB 목표 대비 결과를 기록한다.

## 스펙에서 확정할 사항

- 동시 탈락과 제한 시간까지 남아 있는 프롭의 순위 판정 및 양자화 오차 허용 범위를 확정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-STACK`, `PRD-ARCH-REPLAY`, `PRD-PROP-CATALOG`, `PRD-TRACK-CONDITIONS`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
