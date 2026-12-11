# Decisions Log

기술 결정과 그 이유를 기록합니다.
canonical docs surface 밖의 unmanaged docs 산출물(예: `docs/plans/*`, `docs/superpowers/*`)이 있더라도, 실제로 채택한 대안과 선택 이유는 이 파일에 다시 남겨 Feature의 결정 이력을 유지합니다.

> ADR(Architecture Decision Record)은 구현 중 내린 중요한 기술/구조 결정을 남기는 기록입니다.
> 나중에 "왜 이렇게 만들었는지"를 추적하고, 팀 합의를 재확인하기 위해 작성합니다.

> 형식: `DNNN: app-foundation 결정 (2026-12-11)`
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


## D001: Next.js App Router와 FSD 공유 모듈 경계 (2026-12-11)

- **Context**: 후속 Feature에서 화면과 서버 코드를 확장할 초기 앱 구조가 필요하다.
- **Decision**: `src/app`은 라우팅과 앱 레이아웃을 소유한다. shadcn/ui는 `src/shared/ui`에 두고 공통 DB 코드는 서버 진입점에서만 사용한다. Node.js 22와 pnpm 10을 기준으로 설치를 고정한다.
- **Rationale**: Next.js의 라우트 진입점을 유지하면서 공유 UI와 데이터 연결을 다른 화면·서버 코드가 재사용할 수 있다.
- **Trace**: HTTP 200과 공용 Badge의 접근성 이름·계산 스타일을 확인했다. Node.js 22.23.2와 pnpm 10.34.5로 새 체크아웃에 설치해 DB 없이 lint·typecheck·build를 실행했다. 현재 eslint-config-next의 하위 플러그인 호환 범위에 맞춰 ESLint 9를 사용하며 npm 레지스트리는 이 버전을 지원 종료로 표시한다.
- **Evidence**: [검증 기록](./tasks.md#테스트-실행-기록)

## D002: 로컬 PostgreSQL과 파일 기반 마이그레이션 (2026-12-11)

- **Context**: 앱과 다음 도메인 개발자가 외부 DB 계정 없이 로컬 DB를 실행하고 동일한 변경을 적용해야 한다.
- **Decision**: PostgreSQL 17을 Compose의 루프백 전용 서비스로 제공한다. 앱과 확인 스크립트는 `pg`와 `DATABASE_URL`을 공유한다. Drizzle Kit로 SQL·메타데이터를 생성하고 적용 내역을 DB에 기록한다.
- **Rationale**: 시스템에 설치된 DB나 스키마를 바로 푸시하는 방식에 의존하지 않고, 동일한 SQL을 독립 DB에서 확인한 뒤 다음 Feature로 이어갈 수 있다.
- **Trace**: 격리 PostgreSQL 17에서 baseline과 중복 실행 시 실패하는 임시 fixture를 적용했다. 같은 마이그레이션 명령을 다시 실행해도 샘플 행·마이그레이션 이력은 동일했다. 접속 오류의 비정상 종료와 자격증명 미출력, 정상 URL 복구를 확인했다.
- **Evidence**: [검증 기록](./tasks.md#테스트-실행-기록)

## Plan 독립 검수 1차 (2026-12-11)

- **검수자** · Bohr, Codex (GPT-6), 읽기 전용 `plan_reviewer`. 요청 설정은 `inherit / high / inherit`였다.
- **결정** · `changes_requested`.
- **검수 대상** · Spec `135a505222332dc3d69abdea941b5429b2bcacaabb7844fdaff37fb59e9ef18f`, Plan `a9b69f828ce3937c37495619e536dcde9cde1b6d2c23c5045355ef99dcf8e1aa`.
- **확인 사항** · 네 인수 조건에 검증이 연결되어 있다. ADR과 상위 문서 영향 판정, 스모크 검사 범위는 스펙과 일치한다.
- **반영할 지적** · AC-1에서 접근성 이름과 계산 스타일 값을 명시한다. AC-2에서 중복 실행이 실패하는 임시 DDL과 적용 이력을 비교한다. AC-3에서 로드할 환경 파일이 없는 실행, 합성 자격증명 미출력, 정상 URL 복구를 검증한다.
- **실행한 확인** · 문서 `nl -ba`와 `shasum -a 256`, CLI 경로 확인, `rg`·`sed`로 설치된 해시 구현 확인, Node.js로 정규화 해시 재계산. 두 해시는 CLI가 지정한 값과 일치했다.
- **잔여 위험** · 마이그레이션 도중 중단 후 복구는 이번 인수 기준의 검증 범위 밖이다.
- **반영 결과** · 세 지적을 계획에 반영했다. 반영 후 Plan 해시는 `15e7e1387e02116641e64c444d4559dcad07d2453fea867fbffda5d7ae51c103`다. 검수는 설정된 1회로 종료했으므로 변경 후 문서는 별도 독립 검수를 거치지 않았다.

## Feature 검수 및 보완 (2026-12-11)

[독립 검수와 조치 근거](./artifacts/review-trace.json)에 검수 대상 커밋·트리와 세 지적을 기록했다. lint의 관리 worktree 제외, Node.js 22의 최소 버전, PostgreSQL 유휴 오류 처리를 반영했고 각각 재현 검사로 확인했다. 설정된 검수 한도 1회로 보완 후 코드는 별도의 독립 검수를 거치지 않았다.

`README.md` 7행에는 Node.js 22.x와 실제 기준 버전 22.23.2가 적혀 있다. 기준 버전은 `package.json`에 선언한 22.13.0 이상 범위를 충족한다. README의 범위 표기에 최소 마이너를 더하는 작업은 README 보호 정책에 따라 별도 편집 요청 시점으로 보류했다.

## PRD 기준선 등록 이력 정비 (2026-12-11)

Feature 작업 공간 준비에 사용한 커밋 `a5c4058`은 같은 Feature ID로 [PRD 원문](../../prd/treadmill-arena-prd.md)을 등록하고 [PRD 색인](../../prd/README.md)을 갱신했다. 통합 후 감사가 이 기준선까지 추적하므로 두 경로를 Plan의 문서 영향과 온보딩 작업의 `Docs`에 연결했다. `ADD`는 기준선에서 원문을 등록한 사실을 가리킨다.

앱·DB 구현의 squash 커밋은 `572b55c`이며 검증된 원본 Feature 커밋 `9904fea`와 같은 트리를 갖는다. 이 사후 기록은 기준선 문서의 추적성을 보완한 내역이다. 계획 검수와 구현 승인의 원본 기록은 통합 시점 커밋에 있다.
