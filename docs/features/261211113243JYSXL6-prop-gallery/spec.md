# Feature Spec: 레이서 도감

## 개요

- **기능 ID**: 261211113243JYSXL6
- **기능명**: prop-gallery
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

누구나 레이서의 외형과 전적을 보고 다음 베팅 후보를 살펴볼 수 있다.

## 포함 범위

- 공용 헤더의 레이서 메뉴에서 공개 `/racers`로 진입한다. 기존 픽셀 UI와 기본 레이서 카드에 승률순·우승순·최신순 정렬을 제공한다.
- 상세 모달에서 회전하는 3D 모델, 물리·파생 스탯, 성향 태그, 최근 확정 5경기와 통산 전적을 제공한다. 미출전은 기록 없음으로 표시한다.

## 작업 경계

유저 제작 필터와 생성·우선 출전은 제외한다. 후원 계약과 인수는 후원 기능을 구현할 때 연결한다.

## 선행 의존성

- [기본 레이서 카탈로그](../261211113243F6DUMR-prop-catalog/spec.md)
- [자동 경주와 SSE](../261211113245AVRQR6-race-lifecycle/spec.md)
- [픽셀 디자인 시스템](../261212051146GKY6E5-pixel-design-system/spec.md)

## 완료 기준

- [ ] 비로그인 사용자가 모바일·데스크톱에서 정렬, 상세 열기·닫기, 헤더 이동을 할 수 있다.
- [ ] 진행 중·취소 경기를 제외하고 최근 기록과 통산 승률이 공식 결과와 일치한다. 미출전·동률·모델 로드 실패도 확인한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-AUTH-ACCESS`, `PRD-PROP-CATALOG`, `PRD-UI-GALLERY`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
