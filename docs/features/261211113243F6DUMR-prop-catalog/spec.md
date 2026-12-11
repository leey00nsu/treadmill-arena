# Feature Spec: 기본 프롭 카탈로그

## 개요

- **기능 ID**: 261211113243F6DUMR
- **기능명**: prop-catalog
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

경주와 프롭 화면에서 동일한 3D 모델, 콜라이더, 스탯을 사용할 수 있다.

## 포함 범위

- 네 아키타입에 걸쳐 MVP 기본 프롭 12종의 GLB·썸네일, 콜라이더와 물리·파생 스탯, 성향 태그를 등록한다.
- 프롭 조회 데이터와 경기 이력을 기반으로 최근 5경기 폼·승률·우승 횟수를 표시할 계약을 정의한다.

## 작업 경계

트랙과 물리 계산은 시뮬레이션, 결과 기록은 라운드, 프롭 상세 화면은 갤러리가 맡는다.

## 선행 의존성

- [앱·DB 개발 기반](../261211113215MCB8XU-app-foundation/spec.md)

## 완료 기준

- [ ] 동일 시드 적용을 반복해도 기본 프롭이 중복되지 않으며 12종의 모델과 콜라이더를 로드할 수 있다.
- [ ] 기본 프롭 질량은 PRD의 3~5배 밸런스 범위를 따르고, 경기 기록이 없는 프롭도 조회할 수 있다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-STACK`, `PRD-PROP-CATALOG`, `PRD-DATA-SCHEMA`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
