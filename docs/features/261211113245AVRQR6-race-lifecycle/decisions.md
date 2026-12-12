# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: race-lifecycle 결정 (2026-12-11)`
> 결정 ID는 Feature별로 독립된 번호를 사용하며 Feature ID와 관계없이 `D001`부터 시작합니다.

기록 원칙:

- 새 ADR 생성에는 `npx lee-spec-kit decision add <feature-ref> --title "..." --context "..." --decision "..." --rationale "..." --evidence "..."` 사용을 우선하세요.
- 수동 작성도 마지막 ADR 뒤에 추가해 D001 → D002 순서를 유지하세요. 문서 안내문 앞에 삽입하거나 기존 ID를 재번호화하지 마세요. 같은 결정의 재실행·검증 결과는 해당 ADR의 Trace/Evidence를 갱신하고, 새 선택이나 범위 변경일 때만 새 ADR을 만드세요.
- 모든 ADR은 **Decision(무엇을 선택했는가)** + **Trace(어떻게 고민했고 무엇을 확인했는가)** 를 함께 남깁니다.
- 작성 타이밍을 고정합니다.
  - 태스크 시작(`[TODO] -> [DOING]`): `Context/Constraints`와 `Trace(초기 가설)`를 1~3줄로 먼저 기록
  - 태스크 완료 직전(`[DOING] -> [DONE]`): `Options/Decision/Rationale`를 최종화하고 `Trace`를 보강
  - PR 머지 후: 실제 결과/영향을 `Trace(머지 후 확인)`에 1~2줄 추가
- 모든 ADR에는 최소 1개 이상의 **Evidence 링크**(커밋/PR/테스트 로그 중 하나 이상)를 남깁니다.
- 디자인 시스템 변경이나 예외를 기록할 때는 영향 받는 규칙과 범위, 예외 이유, 제거 조건, 실행 가능한 정본의 동기화 영향을 함께 남깁니다.

---

## SC-01: 마감 후 경주 준비 지연

- **Status**: RESOLVED
- **Question**: 시뮬레이션이나 업로드가 정상 준비 시간 안에 끝나지 않으면 얼마나 기다릴까요?
- **Options**: 1. 정상 3~5초, 장애 때만 마감 후 최대 15초까지 연장하고 동일 입력으로 한 번 재시도한다. 일시 장애로 인한 취소가 줄지만 대기가 길어질 수 있다. 2. 5초 이내에 준비되지 않으면 재시도 없이 취소한다. 진행 간격이 일정하지만 일시 장애에도 환불 대상이 늘 수 있다.
- **Recommendation**: 1번. 정상 흐름을 유지하면서 일시 장애를 한 번 흡수한다. 두 안 모두 최종 실패 시 취소를 15초간 알리고 전액 환불 대상으로 남긴 뒤 다음 경기를 연다.
- **Answer**: 2026-12-12 사용자가 1번을 선택했다. 평소 3~5초, 장애 시에만 최대 15초까지 기다리며 한 번 재시도한다.
- **Decision**: 정상 준비 구간은 3~5초로 유지한다. 준비 실패·시간 초과 시 마감 시각을 바꾸지 않고 동일한 편성·설정·시드로 한 번만 재시도한다. 첫 시도와 재시도, 사전 다운로드 대기를 합쳐 마감부터 출발까지 최대 15초다. 두 번째 실패나 기한 초과 시 취소로 확정하고 15초간 안내한 뒤 다음 경기를 편성한다. 전액 환불 대상 기록을 남기며 포인트 원장 처리는 후속 베팅 기능에서 담당한다.
- **Spec Refs**: FR-2, FR-5, AC-1, AC-5, [변경 비교 보고서](./artifacts/change-report.html)

<a id="readme-scope"></a>

## 기존 README 안내 범위

루트 README.md 19~64행은 로컬 DB와 웹 앱 실행을 다룬다. 새 독립 실행기와 S3 설정은 이 안내만으로 알 수 없다. docs/prd/README.md는 PRD 원문을 가리키고 docs/features/README.md는 로드맵이다. 기존 README 수정 요청이 없어 편집을 보류한다. 실행 방법과 운영 경계는 docs/prd/race-lifecycle-overview.md에 작성한다.

## D001: 라운드별 단일 확정과 시도 소유권 (2026-12-12)

- **Context**: 동일 경기 중복 편성이나 두 번의 전적 갱신을 막아야 한다.
- **Constraints**: 재시작해도 마감과 15초 상한을 유지한다.
- **Options**: 메모리 타이머만 두면 재시작 때 마감과 이전 시도를 잃는다.
- **Decision**: PostgreSQL의 짧은 트랜잭션으로 편성·시도·확정을 직렬화한다. 시도 번호와 만료 시각으로 늦은 결과를 거절하고 전적 갱신은 종료 확정에 묶는다.
- **Rationale**: 계산·업로드 도중 DB 잠금을 놓으면서도 현재 시도 한 건만 채택할 수 있다.
- **Trace**:
  - **At DOING start**: 저장된 라운드의 기한과 시도 번호를 대조하고 병렬 호출과 종료 롤백 후 같은 전적을 확인한다. 독립 PostgreSQL 17을 준비했다.
  - **Before DONE**: 두 연결의 경합, 7→8→10종·5개 트랙 편성, 입력 고정, 확정 도중 오류·재실행, 6경기 전적·취소 제외를 격리 PostgreSQL 17.12에서 확인했다.
  - **Post-merge check**: 로컬 통합 승인 전이다.
- **Evidence**:
  - **Test/Log**: [현재 카탈로그 전적](../../prd/prop-catalog-overview.md)
  - **검증 근거**: [전이 검사](../../../tests/race-lifecycle.test.ts) 및 격리 SQL 대조. 기존 3개 이력에서 races 이름 충돌을 유도했다. race_entries 생성과 신규 이력 없이 실패했고 충돌 해소 후 두 번 실행해 이력 4개를 확인했다. 실제 2차 시도의 잔여 400ms 동안 680ms 행 잠금을 걸어 게시 거부와 PREPARATION_TIMEOUT, 우승·URL 부재를 확인했다.
- **Consequences**: 트랙과 결과 타입을 shared/replay로 이동해 DB에서 features에 의존하지 않는다. 실제 실행기 재시작은 D002에서 검증한다.

## D002: 사전 재생 자료 게시와 준비 기한 (2026-12-12)

- **Context**: Gzip과 낙하 JSON을 모두 미리 받아야 하는데 부분 게시나 지연이 발생할 수 있다.
- **Constraints**: SC-01과 v1 형식을 유지하고 종속 서비스 장애에도 자동 진행을 보장한다.
- **Options**: 주소를 재사용하면 이전 응답이 새 자료를 덮어쓸 수 있다.
- **Decision**: 별도 Node 실행기가 시도별 고유 경로에 두 자료를 쓰고 공개 경로로 확인한 뒤 출발 예약과 함께 게시한다. 최초 시도와 재시도에 마감 기준 절대 시한을 적용한다.
- **Rationale**: 유효한 한 쌍만 공개하고 독립적인 스케줄러가 웹 재시작과 무관하게 진행할 수 있다.
- **Trace**:
  - **At DOING start**: 두 파일 모두 게시·다운로드한 뒤에만 예약할 수 있도록 한다. 로컬 S3 호환 서버와 독립 DB에서 확인한다.
  - **Before DONE**: PostgreSQL 17과 로컬 S3rver에서 관전자 없이 두 경기 연속 완료 후 세 번째 편성을 확인했다. 단계별 재기동, 게시 시한·손상 및 오류 로그 검증을 통과했다.
  - **Post-merge check**: 로컬 통합 승인 전이다.
- **Evidence**:
  - **Test/Log**: [서버 입출력](../../prd/race-simulation-overview.md)
  - **검증 근거**: [게시 회귀 검사](../../../tests/race-publication.test.ts). HIGH_SPEED 35.517초, STANDARD 33.117초 두 경주 모두 마감 3초 후 출발했다. 출발 1783ms와 1838ms 전에 공개 두 파일을 받아 출전 순서·종료 틱·낙하를 대조했다. BETTING, 1·2차 작업 중, 예약 직후, RACING, RESULT, CANCELLED에서 프로세스를 재시작했다. 중단된 두 작업의 입력 해시 일치, 세 번째 호출 없이 취소, 다음 경기 8종 출전·1승을 SQL로 확인했다. 첫 PUT 응답 5800ms 지연 시 두 번째 시도를 채택하고 T+6004ms 출발을 유지했다. DB 접속·워커·낙하 파일 오류에 가짜 표식을 넣고 실행기 로그에 표식과 시드가 없음을 대조했다.
- **Consequences**: 테스트용 로컬 저장소에서 확인했다. 실제 서비스의 CORS와 보존 기한·운영 지연은 배포 시 설정해야 한다.

## D003: 공개용 현재 상태와 SSE 재합류 (2026-12-12)

- **Context**: 연결이 끊겼다가 돌아와도 공통 라운드와 시각을 알려야 한다.
- **Constraints**: 비로그인 조회, 서버 시각, 결과 공개 시점과 연결 해제를 지킨다.
- **Options**: 프로세스 내부 전환 이벤트만 보내면 연결 공백 때 상태를 잃는다.
- **Decision**: 서버 시각이 포함된 공개 상태 변환을 HTTP와 SSE가 공유한다. SSE는 최신 DB 상태를 구독 시 즉시 전송하며 변경 순서로 중복을 가린다.
- **Rationale**: 이벤트 이력 의존 없이 재연결 직후 현재 상태를 회복하고 비공개 필드를 일관되게 제외한다.
- **Trace**:
  - **At DOING start**: 독립 HTTP와 SSE 두 연결에서 출발 전 파일 수신, 공개 필드·순서와 연결 종료 정리를 확인한다.
  - **Before DONE**: 독립 현재 조회와 SSE 두 개에서 공개 단계, 마감·게시와 연장·결과, 다음 경기 재연결 및 단절 후 조회 중단을 확인했다.
  - **Post-merge check**: 로컬 통합 승인 전이다.
- **Evidence**:
  - **Test/Log**: [관전 시각](../../../src/shared/replay/timing.ts)
  - **검증 근거**: [중계 회귀 검사](../../../tests/race-stream.test.ts)와 로컬 프로덕션 빌드. 예약 커밋과 웹 조회에 각각 100ms를 지연했다. 정상 경기는 마감 3초 후 출발했으며 HTTP와 SSE 두 요청은 출발 824·818·818ms 전 두 파일을 받았다. 지연 경기는 2차 게시를 T+13625ms에 채택했고 T+14625ms 출발 전 724·591·590ms를 확보했다. 5059틱 경기에서 연장 관전 65초=4500틱, 결과, 이전 ID로 재접속 시 2.1, 마지막 구독 해제 후 추가 쿼리 0회를 확인했다. 초기 503과 중계 중 unavailable 종료·복구, 취소 FULL과 우승·URL 부재, 웹·실행기 로그에 가짜 자격증명·시드·오류 표식 부재를 검사했다.
- **Consequences**: 200ms 폴링은 프로세스 단위로 공유한다. 실제 외부망과 장기 부하는 미검증이다.

## 구현 계획 독립 검수

- 2026-12-12 · Round 1/1 · Status Done · Decision changes_requested. Codex 독립 검수자 Meitner (01a26864-905d-73a2-af16-b6e40b7a64ea, plan_reviewer, model inherit, reasoning high, onUnavailable inherit).
- Reviewed Spec Hash `f2804e1a768eaf94bd6cdd2982f6d358bb59151048f4cab8cd508a40c705868b`
- Reviewed Plan Hash `d668609e19d466db615f2598ffb2b22cfa4dff4f067505c4c090d78f8175d52e`
- 검수자가 [스펙](./spec.md)과 [계획](./plan.md)의 검수 메타데이터 제외 해시를 확인했다. FR-1~5·AC-1~5 대응, 관전 시각 40167·68106·70000ms와 4500틱, 실패·롤백과 문서 영향 판단을 대조했다. 코드 실행과 Tasks·ADR 본문 검수는 범위 밖이었다.
- F01 (P1, 계획 125~130행) · 일정 단계별 실제 실행기 재시작과 SQL·워커 호출 독립 관찰이 필요하다.
- F02 (P1, 계획 41·50·126~127행) · 예약 채택과 외부의 실제 수신은 다르다. DB·조회 지연과 마감 부근에서 사전 다운로드를 검사해야 한다.
- F03 (P2, 계획 58·114~116·126~127행) · 가짜 비밀·시드·내부 오류 표식으로 HTTP·SSE와 웹·실행기 로그를 확인해야 한다.

F01~F03의 독립 관찰 절차와 시간 기준을 [검수 후 추가 검증 기준](./plan.md#검수-후-추가-검증-기준)에 반영했다. 남은 지적은 없다. 검수 후 계획 해시가 변경되며 추가 검수 없이 진행한다. 실환경의 결합 지연과 중단 복구는 구현 후 대조할 위험이다.

## 구현 독립 검수

- 2026-12-12 · [검수 결과와 근거](./artifacts/feature-review.json) · Round 1/1 · Status Done · Decision changes_requested · Codex Ampere (feature_reviewer, model inherit, reasoning high, onUnavailable inherit).
- 재시도 잔여 시간 계산, HEAD 요청의 구독 정리, 운영 문서의 경기 주기 설명 보완
- 검수 대상 `9da550162c9ca55415a8931fefc8462cb432c3b3..15398710a5ade09282ffa80d9d246214bc03479b`, 트리 `1a0348e0c45b076869008fe503dc1ea2de59f800`.

<a id="lifecycle-review-fix"></a>

## 독립 검수 반영과 재검증

- F01 · [시도 획득](../../../src/features/race-lifecycle/store.ts)에서 잠금과 검증이 끝나고 DB 시각을 조회하기 직전에 로컬 단조 시계를 읽는다. DB가 판정한 남은 시간을 이 기준점에 더한다. [실행기](../../../src/features/race-lifecycle/loop.ts)는 커밋 응답 이후의 잔여 시간만 사용한다. 채택 시 잠금 이후 DB 기한을 다시 판정한다. [회귀 검사](../../../tests/race-publication.test.ts)에서 T+11500ms 요청, 1300ms 잠금과 10ms 커밋 후 작업 예산은 1190ms였고 한 번 게시했다.
- PostgreSQL 17의 독립 연결에서 실제 advisory lock을 1300ms 유지했다. 실제 워커는 남은 1177ms에 호출됐으나 기한 안에 완료되지 않아 취소됐다. 동일한 시간 조건에 미리 계산한 워커 결과를 주입하자 1179ms가 남았고, 실제 로컬 S3 호환 게시·공개 확인 뒤 T+12935ms에 채택하고 T+13935ms에 출발하도록 예약했다.
- 별도 격리 DB에서 T+8600ms부터 2900ms 동안 잠갔다. 두 번째 시도에 2469ms가 남아 실제 Rapier 워커를 한 번 실행하고 로컬 S3 호환 서버에 게시했다. T+13258ms 채택과 T+14258ms 출발 예약을 DB에서 확인했다. 다른 경기에서는 게시 직전 행 잠금을 만료 이후까지 잡자 채택이 거부되고 PREPARATION_TIMEOUT으로 취소됐다.
- F02 · [HEAD 경로](../../../src/app/api/races/events/route.ts)와 [구독 검사](../../../tests/race-stream.test.ts)를 추가했다. 로컬 Next.js 프로덕션 서버에서 HEAD 세 번 모두 본문 없이 200을 받았다. 쿼리 수는 응답 직후와 1.6초 뒤 3회로 같았다. GET 구독 중에는 증가했고 해제 후 750ms 동안 7회로 유지됐다.
- F03 · [PRD 운영 설명](../../prd/treadmill-arena-prd.md)에서 고정 3분 표현을 제거했다.
- 임시 서버·DB 정리 후 전체 검사 79개, 린트·타입·빌드와 공용 문서 검사를 통과했다. 미해결 지적은 없다. 검수 대상 1539871 이후 수정된 구현은 최대 검수 횟수 1회에 따라 추가 독립 검수를 받지 않았다. 로컬 관측값으로 실제 CDN과 장기 부하의 동작을 보장하지 않는다.
