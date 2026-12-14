# Feature Spec: 상시 실행 배포와 복구

## 개요

- **기능 ID**: 261211113242WVQBLW
- **기능명**: always-on-runtime
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

운영자가 상시 실행되는 런타임에서 경주, 리플레이 배포, SSE 관전을 운영할 수 있다.

## 포함 범위

- VPS/Docker용 Node.js 실행 구성과 PostgreSQL·S3 호환 스토리지·OAuth 환경 구성을 마련한다.
- 워커·스케줄러·SSE에서 장애와 재시작 복구를 관측하고, 배포 환경과 로컬 HTTP/1.1로 관전 연결을 검증한다.

## 작업 경계

호스팅 업체 선정·실제 외부 배포는 운영 환경이 정해질 때 진행한다. 관리자 대시보드와 포인트 경제 모니터링은 관리자 Feature에서 다룬다.

## 선행 의존성

- [베팅·배당·정산](../261211113242ZU8WWJ-betting-settlement/spec.md)
- 자동 경주·SSE를 기반으로 배포 준비를 시작할 수 있다. 최종 복구 검증에는 관중석·업적·스폰서십·황금 확성기·전광판이 필요하다.

## 완료 기준

- [ ] 프로덕션형 환경에서 여러 라운드가 연속 진행되고 SSE를 통해 받은 URL로 GLB·리플레이를 읽을 수 있다.
- [ ] 프로세스 종료·재시작 후 라운드가 복구되고 브라우저가 재연결하며 기존 결과·지급이 중복되지 않는다.
- [ ] 재연결 후 좌석 수와 노출 잔여 시간이 복구되고 계약·광고 대기열과 업적·후원·응원 원장에 중복 처리가 없다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-LIVE-AUDIENCE`, `PRD-SPONSORSHIP`, `PRD-LIVE-MARQUEE`, `PRD-ARCH-STACK`, `PRD-ARCH-REPLAY`, `PRD-RACE-CYCLE`, `PRD-OPS-RUNTIME`, `PRD-OPS-LOCAL-SSE`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
