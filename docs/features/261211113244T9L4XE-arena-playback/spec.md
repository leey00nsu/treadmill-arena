# Feature Spec: 3D 경기장과 동기 재생

## 개요

- **기능 ID**: 261211113244T9L4XE
- **기능명**: arena-playback
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

비로그인 관전자도 데스크톱과 모바일에서 같은 순간의 경주를 볼 수 있다.

## 포함 범위

- `/arena`의 반응형 레이아웃과 Three.js 씬을 구성한다. LOCKED 리플레이 선다운로드, Clock Sync, 20Hz 프레임의 위치 Lerp·회전 Slerp를 적용한다.
- 대기 인트로, 카운트다운, 세 가지 카메라, 프롭 이름표, 트랙·라운드·속도·경사 HUD와 킬 피드, 우승 프롭 클로즈업·폭죽을 제공한다.
- 베팅·응원·내역을 연결할 데스크톱 패널과 모바일 탭 영역을 구성한다.

## 작업 경계

베팅·획득 포인트·응원·참여자 수는 각 기능이 채운다. 랜딩은 공용 재생 부분을 재사용한다.

## 선행 의존성

- [자동 라운드와 경기 SSE](../261211113245AVRQR6-race-lifecycle/spec.md)

## 완료 기준

- [ ] 시계가 다른 두 클라이언트와 중간 입장 클라이언트가 같은 서버 시각에 같은 프레임·탈락 이벤트를 재생한다.
- [ ] 데스크톱 70/30 배치와 모바일 상단 40~45% 캔버스를 확인하고 대표 환경에서 60fps 목표 대비 결과를 기록한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-REPLAY`, `PRD-RACE-CYCLE`, `PRD-AUTH-ACCESS`, `PRD-UI-ARENA`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
