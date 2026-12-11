# Feature Spec: Google 인증과 권한

## 개요

- **기능 ID**: 261211113243AVYGEG
- **기능명**: google-auth
- **대상 레포**: treadmill-arena
- **작성일**: 2026-12-11
- **상태**: Draft

## 목적

관전자는 바로 경기를 볼 수 있고, Google 로그인 사용자는 자신의 권한에 맞는 기능을 이용한다.

## 포함 범위

- Better Auth와 Drizzle Adapter, 인증 테이블, Google 로그인·로그아웃 및 세션을 구성한다.
- `ADMIN_EMAILS`로 관리자 역할을 판정하고 서버의 세션·권한 검사와 공용 로그인 모달을 제공한다.

## 작업 경계

유저 포인트와 전적 컬럼은 소유 도메인에서 추가한다. 화면과 각 쓰기 요청에는 해당 Feature가 공용 권한 검사를 연결한다.

## 선행 의존성

- [앱·DB 개발 기반](../261211113215MCB8XU-app-foundation/spec.md)

## 완료 기준

- [ ] 비로그인·일반·관리자 요청으로 공개 관전, 로그인 필요 동작, `/admin`의 비인가 404 정책을 검증한다.
- [ ] 목록에 있는 Google 계정에만 관리자 역할이 부여되고 이메일·비밀번호 인증이 제공되지 않는다.

## 스펙에서 확정할 사항

- `ADMIN_EMAILS`에서 이메일 제거 시 기존 관리자 역할과 세션을 언제 회수할지 정한다.

## 관련 문서

- PRD: [Treadmill Arena](../../prd/treadmill-arena-prd.md)
- PRD Refs: `PRD-ARCH-STACK`, `PRD-AUTH-ACCESS`, `PRD-DATA-SCHEMA`
- [Feature 로드맵](../README.md#treadmill-arena-feature-로드맵)
