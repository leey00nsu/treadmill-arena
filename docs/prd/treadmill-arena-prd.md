# PRD: 3D 런닝머신 경주 웹 게임 (가칭: Treadmill Arena)

| 항목 | 내용 |
| :--- | :--- |
| **문서 버전** | v1.0 (Handoff Draft) |
| **작성일** | 2026-12-11 |
| **핵심 스택** | Next.js (App Router), TypeScript, PostgreSQL, Drizzle ORM, Tailwind CSS (shadcn/ui), FSD 패턴, Three.js, Rapier3D, SSE, Better Auth |

## 1. 프로젝트 개요

### 1.1 제품 비전

일상 사물(과일, 생활용품 등)이 런닝머신 위에서 물리 엔진 기반으로 경쟁하는 **24시간 자동 진행 3D 관전·베팅 웹 게임**. 유저는 비로그인 상태로도 실시간 경주를 관전할 수 있으며, 구글 로그인 후 무료 포인트로 베팅하거나 텍스트 입력만으로 자신만의 3D 프롭(`.glb`)을 생성해 경기에 출전시킬 수 있다.

### 1.2 핵심 코어 루프

> **접속 및 일일 보상(10P)** → **트랙 조건·프롭 스탯 분석 후 베팅** → **실시간 3D 경주 관전 및 원클릭 응원** → **포인트 축적 및 AI '내 프롭' 생성** → **내 프롭 출전 및 우승 로열티 획득**

## 2. 기술 스택 및 시스템 아키텍처

### 2.1 기술 스택 (PRD-ARCH-STACK)

- **Frontend:** Next.js (App Router), Tailwind CSS, shadcn/ui, Three.js, FSD (Feature-Sliced Design)
- **Backend & DB:** Next.js Route Handlers / Server Actions, PostgreSQL, Drizzle ORM
- **Physics Engine:** `@dimforge/rapier3d-compat` (Node.js Worker Thread에서 서버 사이드 실행)
- **Real-time:** SSE (Server-Sent Events) — 단방향 상태 브로드캐스트, 관전자/베팅자 수, 응원 팝업
- **Auth:** Better Auth (Google OAuth 전용)
- **Storage / CDN:** S3 호환 스토리지 (Cloudflare R2 등) — 경량 GLB 모델 및 20Hz 바이너리 리플레이 파일 배포

### 2.2 동기화 아키텍처 (Pre-baked Playback, PRD-ARCH-REPLAY)

클라이언트별 물리 연산 오차를 원천 차단하고 동시 접속자 확장성을 확보하기 위해 **서버 사전 시뮬레이션 + 클라이언트 보간 재생** 방식을 채택한다.

1. **서버 물리 워커:** 베팅 마감 직후 Rapier3D(60Hz)로 경주 전체를 연산한다. 대표 경주의 물리 계산 목표는 0.2~0.5초이며 워커 시작과 인코딩 시간은 별도로 측정한다. [워커 실행 및 리플레이 계약](./race-simulation-overview.md)
2. **리플레이 압축:** 본 경주를 **20Hz 바이너리(`ArrayBuffer`, `Int16` 양자화 + Gzip)**로 압축(약 40~70KB)해 CDN에 업로드한다. 낙하 자세는 별도 JSON으로 제공한다. 탈락 이벤트 로그(JSON)와 `raceStartsAt` 타임스탬프를 SSE로 브로드캐스트한다.
3. **클라이언트 재생:** 접속 시 서버와 Clock Sync(`serverTimeOffset`)를 맞추고, `elapsed = (Date.now() + serverTimeOffset) - raceStartsAt` 기준으로 Three.js에서 위치(`Lerp`)와 회전(`Slerp`)을 60fps 이상으로 보간 재생. 중간 입장 유저도 100% 동일한 장면 시청.

## 3. 핵심 기능 요구사항

### 3.1 자동 경주 사이클 (PRD-RACE-CYCLE)

약 2~3분 주기로 무한 반복한다.

| 단계 | 소요 시간 | 서버 동작 | 클라이언트 동작 |
| :--- | :--- | :--- | :--- |
| **1. BETTING** | 60초 | 출전 프롭(8~10종) 및 트랙 조건 공개, 베팅 접수, 배당률 SSE 송출 | 프롭 대기 인트로 뷰, 스탯 확인 및 베팅 UI 활성화 |
| **2. LOCKED** | 3~5초 | 베팅 마감, Rapier3D 시뮬레이션 실행, 리플레이 바이너리 생성/배포 | 카운트다운 표시, 리플레이 바이너리 사전 다운로드 |
| **3. RACING** | 정규 최대 60초 + 연장 관전 최대 10초 | `raceStartsAt` 브로드캐스트 | 3D 보간 재생, 킬 피드·계기판 HUD·응원 팝업 활성화 |
| **4. RESULT** | 15초 | 패리뮤추얼 정산, 로열티 지급, 유저 연승/연패 갱신 | 우승 프롭 클로즈업, 폭죽 연출, 획득 포인트 배너 |

#### 종료와 순위

- 매 물리 틱에 발생한 모든 탈락을 반영한 뒤 생존자가 한 종 이하면 즉시 종료한다. 정규 60초(3,600틱)에도 두 종 이상 남으면 다음 틱부터 최대 30초(총 5,400틱) 연장한다.
- 연장에서도 벨트는 정규 종료 속도에서 물리 시간 1초마다 0.1m/s씩 계속 빨라진다. 경사와 폭, 마찰은 출발 때와 같다. 물리는 계속 60Hz로 계산하고 연장 구간만 3배속으로 재생한다. 관전 시간은 최대 70초다.
- 생존자를 먼저 배치하고 탈락자는 탈락 틱이 늦을수록 앞선다. 상한까지 생존한 프롭끼리는 종료 틱의 몸체 원점이 트랙 진행축에서 더 앞선 순으로 정하며 탈락 시각은 비워 둔다.
- 같은 틱에 탈락한 프롭끼리는 각자 트랙 안에 있던 마지막 틱의 몸체 원점을 진행축에서 비교한다. 위치까지 같으면 경주 시드로 정한 고유 우선순위를 적용한다. 같은 틱에 전원이 탈락해도 우승자 한 종과 중복 없는 전체 순위를 확정한다.

#### 탈락 뒤의 장면

- 프롭이 반동판에서 튕겨 벨트 안에 남으면 경주를 계속한다. 이탈이 확정되면 해당 틱에 생존 수와 순위를 반영하고, 같은 모델이 이탈 당시의 속도와 회전으로 모서리를 넘어 아래로 떨어지는 모습을 보여 준다. 공중에서 모델을 제거하지 않는다.
- 서버는 탈락한 프롭마다 별도 물리 세계에서 바닥에 닿을 때까지의 자세를 기록한다. 탈락한 프롭은 경주에 재진입하거나 다른 프롭의 움직임과 순위에 영향을 주지 않는다. 같은 틱에 전원이 탈락하면 우승자를 포함해 모두의 낙하를 재생한다.
- 경기 종료 틱에 우승자와 전체 순위를 표시한다. 결과 화면에서는 경기 시계와 벨트를 멈추고 남은 낙하만 이어서 보여 준다. 일시정지와 배속이 낙하에도 적용되며 탐색과 다시 보기에서 같은 시각의 자세를 복원한다.

### 3.2 프롭 시스템 및 물리 스탯 (PRD-PROP-CATALOG)

- **초기 기본 프롭 (12~16종, 4개 아키타입):**
  - *원통형:* 콜라 캔, 박스테이프(청테이프), 두루마리 휴지, 컵라면, 건전지(AA)
  - *구형/타원형:* 수박, 사과/오렌지, 테니스공, 달걀(또는 럭비공)
  - *박스/납작형:* 벽돌, 우유팩(1L), 스마트폰, 주방 스펀지
  - *비정형/예능형:* 바나나, 러버덕, 미니카, 크록스
- **물리 능력치 (UI에는 5칸 바 또는 S~D 등급 / 오각형 레이더 차트로 표시):**
  - `무게 (mass)`: 충돌 시 밀어내는 힘 (게임 밸런스를 위해 최소~최대 질량 차이는 3~5배 이내로 압축)
  - `접지력 (friction)`: 경사진 벨트와 접촉할 때 미끄러짐에 저항하는 정도
  - `탄성 (restitution)`: 충돌 시 튕겨 나가는 정도
  - `구름성 (rollingScore)` & `안정성 (stabilityScore)`: 형태 기반 파생 스탯
- **메타 정보:** 최근 5경기 폼, 통산 승률/우승 횟수, 성향 태그(`#초중량탱커`, `#변수창출` 등)

### 3.3 트랙 조건 (PRD-TRACK-CONDITIONS)

매 라운드 트랙을 무작위로 정해 사전 공개한다. 경사는 출발부터 연장 종료까지 고정한다. 첫 20초 동안 고속 트랙은 1.75m/s에서 9m/s로, 나머지 트랙은 1m/s에서 7m/s로 선형 가속한다. 이후 모든 트랙에서 물리 시간 1초마다 0.1m/s씩 속도가 증가한다. 정규 60초와 연장 상한 90초의 속도는 고속 트랙에서 각각 13m/s와 16m/s, 나머지 트랙에서 11m/s와 14m/s다.

- `STANDARD`는 경사 1°의 기본 트랙이다.
- `STEEP_INCLINE`은 경사 5°의 급경사 코스로 접지력이 높은 프롭에 유리하다.
- `HIGH_SPEED`는 경사 1°의 고속 벨트로 구름성이 높은 프롭에 유리하다.
- `BRAWL`은 경사 1°의 좁은 벨트에 여러 프롭이 출전하는 난투전으로 무게와 안정성이 중요하다.
- `SLIPPERY`는 경사 1°에 벨트 마찰력이 낮아 탄성이 높은 프롭의 역전 기회가 크다.

### 3.4 포인트 경제 설계 (PRD-POINT-REWARDS, PRD-POINT-BETTING, PRD-POINT-SPENDING)

순수 무료 포인트이며 현금화와 유료충전을 금지한다.

- **공급 (PRD-POINT-REWARDS):**
  - 일일 출석 보상: `+10 P` (매일 1회)
  - 파산 구제: 잔액 `0 P`이고 진행 중인 베팅이 없을 때 다음 경기 전 `+1 P` 자동 지급
  - 프롭 우승 로열티: 내가 만든 프롭이 우승 시 제작자에게 `+5 ~ 10 P` 지급
- **베팅 (PRD-POINT-BETTING):**
  - 배당률 = `(전체 베팅 풀 × 0.95) / 해당 프롭 총 베팅액` (5% 시스템 소각)
  - 초기 유저 부족 시 재미 유지를 위해 모든 프롭에 서버 가상 시드(`seedPool: 5 P`) 기본 배치
- **소비 (PRD-POINT-SPENDING):**
  - 내 프롭 생성 (Text-to-GLB): `100 ~ 200 P`
  - 우선 출전권 (다음 경기 강제 출전): `20 P`

### 3.5 AI '내 프롭 추가' 파이프라인 (Text-to-GLB, PRD-AI-PROPS)

유저가 프롭 명칭 입력 시 비동기 큐(Queue)로 처리하며, 동일 명칭(`normalizedName`) 존재 시 기존 에셋 캐싱/재활용.

1. **프롬프트 정제 & 모더레이션:** LLM으로 비속어 필터링 및 3D 생성용 영문 프롬프트 변환.
2. **3D 모델 생성:** Text-to-3D API (Tripo3D, Meshy 등) 호출.
3. **경량화 후처리:** 폴리곤 2,000~3,000개 이하로 Decimation, 텍스처 512px 리사이징, Draco 압축(목표 200KB 이하).
4. **정규화 & 콜라이더 추출:** 바운딩 박스 최대 길이 통일(0.5m~1.0m) 및 Rapier3D용 Convex Hull 정점 데이터 추출 후 DB 저장.

### 3.6 실시간 상호작용 (채팅 없음, PRD-LIVE-ENGAGEMENT)

- **라이브 지표 (SSE):** 현재 SSE 연결 기반 `실시간 관전자 수` + 현재 라운드 `베팅 참여자 수` 상시 노출.
- **원클릭 응원 팝업:** 유저가 선택한 프롭에 대해 사전 정의된 버튼 클릭 시(`🔥 [프롭] 이겨라!!`, `😱 [프롭] 떨어지지 마!!`, `💥 [프롭] 다 밀어버려!`, `💸 [프롭] 내 전재산 걸었다` 등) SSE로 전파되어 모든 유저 화면 하단에 2~3초간 플로팅 팝업 후 소멸.
- **도배 방지:** 유저당 3~5초 쿨타임 적용, 동시 다발 클릭 시 콤보(`x5`) 집계.

## 4. 사용자 권한 및 인증 (Better Auth, PRD-AUTH-ACCESS)

- **인증 방식:** Better Auth + Drizzle Adapter, **Google OAuth 전용** (이메일/비밀번호 비활성화).
- **관리자 지정:** 환경변수 `ADMIN_EMAILS`에 등록된 구글 이메일로 가입/로그인 시 `role = "admin"` 자동 부여.

| 구분 | 비로그인 (관전자) | 일반 유저 | 관리자 |
| :---: | :---: | :---: | :---: |
| `/`, `/arena`, `/props` 조회 및 SSE 관전 | ✅ | ✅ | ✅ |
| 베팅, 일일 출석, AI 프롭 생성, `/me` | ❌ (로그인 모달 노출) | ✅ | ✅ |
| `/admin` 관리자 대시보드 | ❌ (`404`) | ❌ (`404`) | ✅ |

## 5. 정보 구조(IA) 및 화면 설계

### 5.1 `/` 랜딩 페이지 (PRD-UI-LANDING)

배경에서 실시간 3D 경주가 돌아가는 히어로 섹션, 실시간 관전자 수 배지, `경기장 입장하기` CTA, 3단계 게임 방법 요약.

### 5.2 `/arena` 메인 경기장 (PRD-UI-ARENA)

- *데스크톱:* 좌측 70% 3D 캔버스(HUD: 라운드, 트랙 조건, 관전자/베팅자 수, 킬 피드, 속도/경사도 계기판, 카메라 시점 전환 3종, 프롭 네임태그) / 우측 30% 베팅 패널(퀵 베팅 `1P/5P/10P/ALL-IN`, 스탯 시트) + 하단 원클릭 응원 바.
- *모바일:* 상단 40~45% 3D 캔버스 고정 / 하단 55~60% 탭 전환(`베팅` / `응원` / `내역`).

### 5.3 `/props` 프롭 갤러리 (PRD-UI-GALLERY)

전체 프롭 그리드, 필터(`전체`/`기본`/`유저 제작`), 정렬(`승률순`/`우승순`/`최신순`), 클릭 시 3D 회전 프리뷰 + 스탯·전적 모달.

### 5.4 `/me` 마이페이지 (PRD-UI-PROFILE)

보유 포인트, **현재 연승/연패 스트릭(`+3연승`/`-4연패`)**, 최다 연승, 적중률, 포인트 입출금 원장(`point_ledger`), 내 프롭 목록 및 누적 로열티 수익.

### 5.5 `/admin` 관리자 페이지 (PRD-UI-ADMIN)

AI 프롭 모더레이션(비활성화/삭제) 및 물리 스탯(`mass`, `friction`, `restitution`) 긴급 튜닝, 레이스 스케줄러 일시정지/재개 및 트랙 조건 강제 지정, SSE 접속자·AI 생성 비용 모니터링, 유저 포인트 수동 조정.

## 6. 데이터베이스 스키마 요약 (PostgreSQL + Drizzle ORM, PRD-DATA-SCHEMA)

- **`user` (Better Auth 통합):** `id`, `email`, `name`, `image`, `role('user'|'admin')`, `points`, `lastDailyClaimAt`, `currentStreak`, `maxWinStreak` (+ Better Auth 기본 `session`, `account`, `verification`)
- **`props`:** `id`, `name`, `normalizedName`(unique), `creatorId`, `status('GENERATING'|'READY'|'FAILED')`, `glbUrl`, `thumbnailUrl`, `colliderData`(jsonb), `mass`, `friction`, `restitution`, `rollingScore`, `stabilityScore`, `tags`(text[]), `totalRaces`, `totalWins`, `priorityQueue`
- **`races`:** `id`, `roundNumber`(bigserial), `status('BETTING'|'LOCKED'|'RACING'|'FINISHED')`, `trackCondition`, `trackConfig`(jsonb), `bettingEndsAt`, `raceStartsAt`, `replayUrl`, `winnerPropId`, `totalBetPool`
- **`race_entries`:** `id`, `raceId`, `propId`, `laneIndex`, `seedPool`, `userBetPool`, `finalRank`, `eliminatedAtMs`
- **`bets`:** `id`, `userId`, `raceId`, `entryId`, `amount`, `payout`, `status('PENDING'|'WON'|'LOST'|'REFUNDED')`
- **`point_ledger` (불변 원장, PRD-DATA-POINT-LEDGER):** `id`, `userId`, `type`, `amount`, `balanceAfter`, `referenceId`, `description`, `createdAt`
  - *동시성 원칙:* 모든 포인트 증감은 DB 트랜잭션 내에서 조건부 업데이트(`points >= amount`)와 `point_ledger` 기록을 원자적으로 처리.

## 7. 비기능 요구사항 및 운영 주의사항

- **배포 인프라 (PRD-OPS-RUNTIME):** 상시 실행되는 게임 루프(3분 주기), Rapier3D 워커, SSE 장기 연결을 위해 Vercel 같은 서버리스 환경 대신 **VPS / Docker (Node.js 상시 실행 — Railway, Fly.io, AWS EC2 등)** 배포를 원칙으로 함.
- **법적/정책 준수 (PRD-POINT-FREE-ONLY):** 포인트의 유료 판매 및 현금 환전 기능을 절대 도입하지 않아 사행성(게임물관리위원회 등급 분류 이슈) 리스크를 원천 차단.
- **로컬 개발 참고 (PRD-OPS-LOCAL-SSE):** `localhost`(HTTP/1.1) 환경에서는 브라우저 도메인당 동시 SSE 연결이 최대 6개로 제한되므로 테스트 시 유의.

## 8. 권장 개발 마일스톤

1. **Phase 1 (MVP 코어):** Better Auth(Google) + Drizzle 스키마 구축 → 기본 프롭 12종 Rapier3D 시뮬레이터 + 20Hz 바이너리 리플레이 → `/arena` Three.js 보간 재생 & SSE 동기화 + 베팅/정산.
2. **Phase 2 (소셜 & 메타):** 랜딩(`/`), 프롭 갤러리(`/props`), 마이페이지(`/me` 연승/연패·원장), 원클릭 응원 팝업 & 라이브 관전자/베팅자 수 연동.
3. **Phase 3 (AI & 운영):** Text-to-GLB 비동기 파이프라인(모더레이션·경량화·Convex Hull) + 관리자 페이지(`/admin`) 구축 및 물리 밸런스 튜닝.

Feature 범위, 의존성, 검증 기준은 [Feature 로드맵](../features/README.md#treadmill-arena-feature-로드맵)에서 확인한다.
