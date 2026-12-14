# Feature Spec: 운영자 대시보드와 밸런스

## 개요

- **기능 ID**: 261211113243ZAWH8H
- **기능명**: admin-operations
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

운영자가 경기, 공개 표시, 보상과 포인트 흐름을 점검하고 기록을 남겨 조치한다.

## 포함 범위

- `/admin`에서 레이서 스탯 조정, 스케줄러 일시정지·재개, 트랙 지정, SSE 인원과 좌석 수 확인을 제공한다.
- 닉네임·광고 표시 제한, 상품과 업적 보상 점검, 후원 계약·인수·로열티 및 포인트 발행·소비·환급 내역 조회와 수동 보정을 제공한다.

## 작업 경계

공용 관리자 권한과 불변 원장 규칙을 따른다. AI 생성 비용과 유저 제작 모델 관리는 제외한다.

## 선행 의존성

- [Google 인증과 권한](../261211113243AVYGEG-google-auth/spec.md)
- [상시 실행 배포와 복구](../261211113242WVQBLW-always-on-runtime/spec.md)
- 상점·관중석·업적·후원·황금 응원·전광판·랭킹의 운영 대상과 조회 계약.

## 완료 기준

- [ ] 일반 유저·비로그인 요청은 관리자 화면과 직접 쓰기 요청에서 거부되고 화면은 404를 반환한다.
- [ ] 이미 확정된 결과와 원장을 보존하면서 향후 편성·트랙·밸런스가 변경되고, 모든 수동 포인트 조정이 원장에 남는다.
- [ ] 표시 제한 후 공개 화면에 기본값이 나타나고 수동 조정 사유·시각·처리자와 보정 거래를 추적할 수 있다.

## 스펙에서 확정할 사항

- 일시정지와 스탯 변경의 적용 시점, 광고 중단·환불, 닉네임 제한과 업적 보정 범위를 확정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-AUTH-ACCESS`, `PRD-UI-ADMIN`, `PRD-PROP-CATALOG`, `PRD-TRACK-CONDITIONS`, `PRD-RACE-CYCLE`, `PRD-SPONSORSHIP`, `PRD-LIVE-MARQUEE`, `PRD-ACHIEVEMENTS`, `PRD-LIVE-ENGAGEMENT`, `PRD-DATA-POINT-LEDGER`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
