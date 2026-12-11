# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: prop-catalog 결정 (2026-12-11)`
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

## Spec 결정 확인

2026-12-11 사용자가 `A`로 스펙과 초기 12종 명단을 승인했다.

제공된 폴더 `런닝머신프롭`에서 숫자 접두사 01~18의 GLB와 동일 이름 PNG를 확인했다. 모든 GLB는 glTF 2.0 헤더를 읽을 수 있었다. 제안 명단 12종의 GLB는 합계 23.44 MiB, PNG는 합계 7.90 MiB로, 확인한 PNG 해상도는 1024×1024다. 이 수치는 로컬 원본 파일 크기이며 배포본 목표나 실측 결과가 아니다.

PRD §3.2는 12~16종을, MVP 마일스톤과 등록 초안은 12종을 지정한다. 두 범위를 만족하도록 네 아키타입에서 3종씩 고르고 각 묶음 안에서 실루엣과 형태가 다른 모델을 우선했다. 다음 여섯 원본은 추가 라인업 후보로 파악했다. 두루마리 휴지, AA 건전지, 사과, 오렌지, 주방 스펀지, 크록스. [명단 및 초기 전적 계약](./spec.md#기능-요구사항) · [변경 비교 보고서](./artifacts/change-report.html)

루트 `README.md`의 DB 마이그레이션과 실행 안내에는 기본 프롭 시드와 카탈로그 개요 링크가 없다. 기존 안내는 기반 앱을 실행하는 절차로 유효하며, 새 절차는 카탈로그 공용 개요에 둔다. 기존 README 링크 편집은 사용자가 별도로 요청할 때 반영한다.

## D001: 기본 프롭 배포본과 좌표 규약 (2026-12-11)

- **Context**: 승인된 GLB 원본은 정점 색상으로 외형을 표현하고 그대로 제공하기에는 파일이 크다.
- **Constraints**: -
- **Options**: -
- **Decision**: 로컬에서 단순화한 일반 GLB와 축소 PNG를 제공한다. 배포 모델과 hull을 동일한 미터 단위 Y-up 좌표로 검증한다.
- **Rationale**: 버전 관리되는 배포 파일을 기존 Next.js 정적 제공으로 읽을 수 있으며, 시뮬레이터는 같은 모델 공간에서 hull을 구성할 수 있다.
- **Trace**:
  - **At DOING start**: 제공한 12종의 원본은 `COLOR_0`을 가진 자체 포함 GLB이며 텍스처 이미지를 참조하지 않는다. 정점 색상을 유지하는 Blender 내보내기와 콜라이더 좌표를 별도로 검증한다.
  - **Before DONE**: 정점 색상과 주요 실루엣을 보존했다. 12쌍 모두 HTTP 응답을 받아 GLTFLoader와 PNG 디코더로 열었고 Rapier 0.21.0 콜라이더 12개를 구성했다. 미니카 앞부분과 바나나 굽은 방향을 확인했고 0.75m GLB와 hull 간 축 경계 오차는 최대 0.000000487m였다.
  - **Post-merge check**: Update this line after merge when applicable.
- **Evidence**:
  - **Test/Log**: [크기 기준선](./artifacts/performance/before.json) · [검증 계약](./plan.md#verification-contract)
- **Consequences**: -

### Performance Evidence

- **Requirement / Scenario**: AC-1의 모델·썸네일 개별 전달 파일 크기. 앱 기준선에는 프롭 에셋이 없어 사용자가 제공한 모델 12쌍을 기준 입력으로 삼았다.
- **Goal / Guardrails**: 배포 GLB와 PNG 각각이 대응 원본보다 작아야 한다. 정상 로드와 대표 시점의 실루엣·주요 정점 색상, 좌표 정렬을 검수한다.
- **Status**: 로컬 원본과 배포본 12쌍 측정 완료. 24개 배포 파일이 각각 기준선보다 작다.
- **Before Run**: 2026-12-11 23:03:08 KST, `08d7dc0fcfc3a486f7358d7d402c269724f293b2` 기준에서 원본 파일을 바이너리로 읽어 바이트와 SHA-256을 기록했다.
- **After Run**: 2026-12-11 23:11 KST, 원본 24개 SHA-256 일치 확인 후 Blender 5.4.0 Alpha `745ab9a3e3c5`, `sips`로 생성한 작업 트리를 동일 파일 단위로 측정했다. 별도 출력 경로에서 재생성한 에셋과 hull 25개 SHA-256이 일치했다. 산출물 커밋은 `4a05b86`이다.
- **Reproduce**: 승인된 12개 스템을 원본 폴더와 배포 폴더에서 매핑하고 `Path.stat().st_size` 또는 `wc -c < 파일`로 개별 바이트를 구한다. 같은 유형끼리 합산하고, 개별 최소·최대와 감소율을 계산한다.
- **Sampling / Statistics**: 고정 입력 유형별 12개. 파일 길이를 직접 읽어 분포를 집계한다. HTTP 전송 시간은 측정 지표에 포함하지 않는다.

| 지표 | 단위 | 방향 | Before 실측 | After 실측 | 절대 변화 | 상대 변화율 | 파일 크기 감소율 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| GLB 12개 합계 | B | 감소 | 24,579,508 | 2,758,280 | -21,821,228 | -88.78% | 88.78% |
| PNG 12개 합계 | B | 감소 | 8,280,456 | 1,523,809 | -6,756,647 | -81.60% | 81.60% |

- **Side Effects / Limitations**: 두 직교 시점의 실루엣 IoU는 98.92~99.95%였다. 수박 줄무늬와 컵라면 라벨의 일부 세부 표현이 부드러워졌다. 런타임 전송 지연과 장면 FPS는 측정하지 않았다.
- **Evidence**: [원본 바이트·해시](./artifacts/performance/before.json) · [배포본과 검증 실측](./artifacts/performance/after.json) · [시점별 실루엣 실측](./artifacts/performance/visual-measurements.json)

## D002: 재실행 가능한 기본 프롭 시드 (2026-12-11)

- **Context**: 등록 명령 재실행으로 운영 조정이나 누적 전적이 초기화돼서는 안 된다.
- **Constraints**: -
- **Options**: -
- **Decision**: 안정된 ID와 정규화 이름 고유 키에 기반한 추가 등록을 단일 트랜잭션으로 처리한다. 이미 등록한 기본 프롭은 보존한다.
- **Rationale**: 명시적인 등록 명령은 앱 시작과 DB 마이그레이션을 분리하고, 잘못된 입력과 동시 등록에서 일관성을 유지한다.
- **Trace**:
  - **At DOING start**: 승인 명단에 해당하는 안정된 slug와 에셋·hull을 연결한다. 충돌 처리와 삽입 도중 롤백을 격리 DB의 실제 CLI로 검증한다.
  - **Before DONE**: PostgreSQL 17.12에서 12종을 등록하고 벽돌의 물리 스탯, 태그, 10경기·3승과 우선 출전 값을 조정했다. 재실행은 0개를 추가하고 기존 12개를 보존했다. 이름·ID 충돌 각각과 두 번째 삽입 시 주입한 오류는 배치를 롤백했고 충돌 제거 후 재시도에 성공했다. 동시 실행에서도 총 12종을 유지했다.
  - **Post-merge check**: Update this line after merge when applicable.
- **Evidence**:
  - **Test/Log**: [검증 계약](./plan.md#verification-contract) · [격리 DB 실행 기록](./tasks.md#테스트-실행-기록)
- **Consequences**: -

## D003: 카탈로그와 경기 이력의 읽기 계약 (2026-12-11)

- **Context**: 카탈로그는 아직 경기 테이블과 기록 쓰기가 없는 상태에서 먼저 제공된다.
- **Constraints**: -
- **Options**: -
- **Decision**: 공용 조회에서 통산 카운터와 미산정 승률을 노출하고, 종료 경기 결과에서 최신 다섯 개만 만드는 계약을 정의한다.
- **Rationale**: 이력이 없는 프롭도 일관되게 읽을 수 있고, 이후 라운드 구현이 같은 규칙을 재사용한다.
- **Trace**:
  - **At DOING start**: DB에 등록된 기본 프롭과 정적 URL을 서버 조회로 연결한다. 전적의 통산 값과 최근 목록을 독립적으로 검증한다.
  - **Before DONE**: 실제 PostgreSQL 조회에서 기본 프롭 12종의 전체 필드와 미출전 응답을 확인했다. 조정된 URL과 통산 10경기·3승이 시드 재실행 뒤 유지됐고, 조회 URL의 HTTP 응답 GLB·PNG를 디코딩했다. 별도 완료 경기 fixture에서 최근 5개는 r07, r05, r04, r02, r03이었으며 통산 10/3과 승률 0.3이 유지됐다.
  - **Post-merge check**: Update this line after merge when applicable.
- **Evidence**:
  - **Test/Log**: [검증 계약](./plan.md#verification-contract) · [조회와 전적 실행 기록](./tasks.md#테스트-실행-기록)
- **Consequences**: -

## Plan 독립 검수 1차

- **검수자** · Codex GPT-6, `Noether`, 세션 `01a2656b-e14f-7b33-8780-e5b29dd10cbc`, model inherit · reasoning high · onUnavailable inherit.
- **결정** · `changes_requested`.
- **검수 대상** · Spec `1faa1d0b013ee56330bbc07aefb6269af18e11a18c44f1e62681401d3ffafb98`, Plan `396320ab7c1c0d266c225d3875b90fd021cd23b6c53427138a03f4f883c7c5d7`. 설치된 lee-spec-kit 0.9.25의 정규화 해시 계산으로 둘 다 독립 확인했다.
- **검수 명령** · `nl -ba`, `shasum -a 256`, `command -v`, `python3`, `rg`, `sed`, `node`. 위임받은 Spec과 Plan에 대한 읽기 전용 검수였다.
- **지적** · 트랜잭션에서 실제 삽입 뒤 오류 발생과 기존 값 보존, 내보낸 모델의 축과 hull 정렬, 카탈로그 URL을 통한 GLB·PNG 디코딩과 원본 해시 재검증, 전적의 빈 상태와 최근 5경기·통산 값 분리 판정.
- **범위 검토** · ADR 세 건과 개요 문서 범위, 집중·전체 검사 구성을 확인했다. 작업 연결과 기준선 원본은 주 에이전트가 확인했으며 신규 Gate 검사는 태스크 03에서 등록한다. [태스크](./tasks.md) · [기준선](./artifacts/performance/before.json)
- **반영** · 스펙 범위를 유지하며 Plan과 태스크에 PostgreSQL 실패 주입·값 보존, 모델 축·크기 비교, 실제 URL의 에셋 디코딩, 전적의 고정 기댓값을 추가했다. 설정된 1회 한도에 따라 수정본의 별도 독립 검수는 생략하며, 계획한 동작 검사는 구현 중 실행한다.
- **반영 후 Plan 해시** · `495b72afddcf8997e495d756ca585ae683461ca934256a008f979b2069ffd9f3`. 검수 대상의 원본 해시는 Plan 검수 메타데이터에 유지했다.

## Feature 독립 검수 반영

- 첫 검수 실행은 사용량 한도로 종료됐으며 결과를 남기지 않았다. 같은 모델 상속과 추론 설정의 새 검수자가 1차 검수를 완료했다. [대상 커밋과 독립 검수 결과](./artifacts/review-trace.json)
- PostgreSQL은 JSON의 형식과 배열 구조를 검증한다. 서버 조회는 시드의 3차원 부피 검증을 공유해 부피가 없는 데이터가 카탈로그에서 반환되지 않도록 한다.
- 회귀 테스트는 수정 전에 DB에서 읽은 평면 콜라이더가 거부되지 않아 실패했고, 수정 뒤 통과했다. 격리 PostgreSQL에서 실제로 평면 좌표를 저장해 조회 거부와 정상 데이터 복원 후 12종 조회를 확인했다. [실행 기록](./tasks.md#테스트-실행-기록)
- 검수 1회 한도에 따라 수정한 코드는 격리 DB 검증과 전체 자동 검사로 확인했다. 단일 convex hull은 오목한 부분을 채우며, 경기 조작감과 렌더링 성능은 실제 레이스에서 별도로 확인한다.
