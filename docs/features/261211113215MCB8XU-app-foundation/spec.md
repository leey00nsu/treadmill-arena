# Feature Spec: 앱·DB 개발 기반

## 개요

- **기능 ID**: 261211113215MCB8XU
- **기능명**: app-foundation
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Approved

## 목적

개발자가 빈 환경에서 앱과 PostgreSQL을 띄우고 같은 검사 명령으로 변경을 검증할 수 있다.

## 사용자 스토리

Treadmill Arena 개발자로서 새 체크아웃에서 기존 DB나 외부 계정 없이 개발을 시작하고 싶다. 그래야 다음 Feature부터 앱 라우트와 DB 스키마를 같은 구조에 추가하고 변경을 검증할 수 있다.

## 포함 범위

- **FR-1 앱 실행 기반** — Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui를 설정한다. 라우트, FSD 공유 UI, 서버 DB 코드의 위치를 정하고 기본 경로에서 CSS와 공용 컴포넌트가 적용된 앱 화면을 확인할 수 있게 한다.
- **FR-2 로컬 DB와 마이그레이션** — Docker Compose로 로컬 PostgreSQL을 실행하고, 환경변수로 연결 정보를 주입한다. Drizzle 연결 및 마이그레이션 생성·적용 명령을 제공한다. 도메인 테이블은 각 소유 Feature에서 추가한다.
- **FR-3 개발 명령과 완료 검사** — 저장소 README에서 도구 준비, 의존성 설치, DB 시작, 환경 설정, 앱 실행 및 DB 검증 방법을 안내한다. lint·typecheck·프로덕션 빌드 명령을 제공하고 lee-spec-kit 완료 검사에 연결한다.

## 작업 경계

Google 인증과 도메인 테이블은 각 도메인 Feature에서 추가한다. 스케줄러·워커·SSE를 포함한 운영 환경 배포는 상시 실행 Feature에서 다룬다.

## 선행 의존성

없음.

## 완료 기준

- [ ] **AC-1 앱 실행** — 새 체크아웃에서 README대로 의존성을 설치하고 개발 서버를 띄우면 기본 경로가 HTTP 200으로 렌더링되며 Tailwind CSS와 공용 UI가 적용된다.
- [ ] **AC-2 로컬 DB** — Compose가 띄운 빈 PostgreSQL에 예시 환경 설정으로 접속할 수 있다. 격리된 검증 DB에서 Drizzle이 생성한 마이그레이션을 적용한 뒤 같은 명령을 다시 실행해도 중복 적용이 발생하지 않는다.
- [ ] **AC-3 실패와 설정** — DB 확인 명령은 접속 실패를 비정상 종료로 알리고 접속 문자열이나 비밀번호를 출력하지 않는다. 실제 자격증명을 담은 로컬 환경 파일은 Git 추적에서 제외된다.
- [ ] **AC-4 반복 검증** — 앱을 실행 중이거나 DB에 연결된 상태에 의존하지 않고 lint·typecheck·프로덕션 빌드가 통과하며, lee-spec-kit이 같은 명령을 Feature 완료 검사로 실행한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-STACK`, `PRD-DATA-SCHEMA`, `PRD-OPS-RUNTIME`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
