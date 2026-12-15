# Treadmill Arena 개발 원칙

## 프로젝트 미션

일상 사물이 런닝머신 위에서 경쟁하는 3D 경주를 웹에서 관전하고 참여할 수 있게 한다. 제품 요구사항과 게임 규칙은 [PRD](../prd/treadmill-arena-prd.md)에서 관리한다.

## 기술 스택과 실행 환경

- Node.js는 22.13.0 이상의 22.x와 pnpm 10.x를 사용한다. 기준 버전은 루트 `.node-version`과 `package.json`의 `packageManager`에 기록하고, 새 체크아웃에서는 `pnpm install --frozen-lockfile`로 의존성을 설치한다.
- 웹 앱은 Next.js App Router, TypeScript strict, Tailwind CSS와 shadcn/ui를 사용한다. 린트는 ESLint로 실행한다.
- 로컬 데이터베이스는 Docker Compose로 실행하는 PostgreSQL 17이다. 서버는 `pg` 드라이버와 Drizzle ORM을 사용하고, 마이그레이션은 Drizzle Kit로 관리한다.

## 앱과 데이터베이스의 경계

- `src/app/`은 라우트, 레이아웃, 전역 스타일을 소유한다. `src/shared/ui/`는 공용 UI를, `src/shared/lib/`는 공용 유틸리티를 소유한다.
- FSD(Feature-Sliced Design) 의존성은 상위 레이어에서 하위 레이어로 향한다. 앱과 도메인 레이어는 `shared`를 참조할 수 있다. `shared`는 앱 라우트나 도메인 레이어를 참조하지 않는다. 실제 코드가 생길 때 필요한 레이어를 추가한다.
- `src/shared/db/connection.ts`의 연결 생성은 서버 실행 시점의 진입점에서 호출한다. DB 모듈을 클라이언트 코드에서 가져오거나 공용 UI 모듈에서 다시 내보내지 않는다. 프로젝트 빌드는 DB 연결 없이 수행할 수 있어야 한다.
- `src/shared/db/schema.ts`를 변경하면 `pnpm db:generate`로 SQL과 메타데이터를 생성하고, 검토한 `drizzle/` 변경분을 스키마와 함께 버전 관리한다. 적용할 DB를 확인한 뒤 `pnpm db:migrate`를 실행한다. 마이그레이션 재적용과 실패 경로는 격리된 개발용 DB에서 확인한다.

## 로컬 설정과 자격증명

- `.env.example`에는 공유 가능한 개발 예시와 운영 설정 이름만 둔다. 실제 설정과 자격증명은 Git에서 제외되는 로컬 환경 파일이나 셸 환경에 둔다.
- 개발용 `compose.yaml`은 로컬 DB만 실행하고 호스트의 루프백 주소에 포트를 게시한다. Compose의 호스트 포트를 바꿀 때는 `POSTGRES_PORT`와 `DATABASE_URL`의 포트를 함께 바꾼다.
- 운영은 [Coolify 직접 빌드](../prd/runtime-deployment.md)를 사용한다. 별도 PostgreSQL 17과 동일 리플레이 볼륨을 유지하고 호환 마이그레이션·시드 이후 한 이미지의 감독자가 웹과 경주 실행기를 서로 다른 UID로 실행한다. 웹은 리플레이 읽기만 허용하고 실행기만 게시·정리한다. DB 소유권과 경기 경계, 양쪽 준비 및 볼륨 확인을 거친 버전만 일반 요청과 편성을 받는다. SSE 버퍼링을 끈다.
- 전환 중 직전 소유자의 동일 감독 프로세스는 DB 세션과 해당 세대의 서비스 이력이 확인된 경우에만 공개 안내, 현재 경기와 검증된 정적 자산·리플레이를 읽기 전용으로 제공한다. 수신 헤더로 권한을 결정하지 않는다. 인증 정보, 보호 경로, 쓰기와 새 개인 SSE는 전달하지 않는다. 최초 대기 후보와 재시작한 이전 버전은 이 예외를 상속하지 않는다. Docker의 라우팅 가능 여부를 편성·쓰기 권한이나 활성 준비의 근거로 사용하지 않는다.
- 앱과 DB 명령은 `DATABASE_URL`을 사용한다. 자격증명은 서버 환경에 두고 `NEXT_PUBLIC_` 변수, 클라이언트 코드, 로그에 포함하지 않는다. `pnpm db:check`의 실패 메시지에는 연결 URL이나 비밀번호를 출력하지 않는다.

## 개발 검사

- `pnpm dev`로 앱을 실행하고 `pnpm db:check`로 DB 연결을 확인한다. 로컬 환경 설정과 실행 순서는 [루트 README](../../README.md)를 따른다.
- 완료 검사는 `pnpm lint`, `pnpm typecheck`, `pnpm build` 순서로 실행한다. 세 명령은 개발 서버와 DB를 종료한 상태에서 통과해야 한다.

## 언어와 표기

- 답변, 주석, 커밋 메시지는 한국어로 작성한다.
- 코드와 파일명은 영어를 사용한다.
- 날짜와 시간은 사용자 PC의 시스템 시간을 기준으로 기록한다.
