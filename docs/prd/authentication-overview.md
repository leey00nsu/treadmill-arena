# 인증과 권한

홈(`/`), 경기장(`/arena`), 레이서 도감(`/racers`)은 게스트에게도 공개된다. 홈은 세션 조회와 별도로 중계와 ‘경기장 입장하기’ 링크를 제공한다. 인증 설정이 없거나 조회에 실패하면 게스트로 표시한다. 로그인한 채 홈을 열어도 지갑·개인 베팅을 조회하거나 출석·구제 지급을 시작하지 않는다.

세 화면의 공용 헤더에서 설정 오른쪽의 계정 아이콘을 누르면 게스트에게 Google 로그인 모달이 열린다. 성공하면 `/auth/return`을 거쳐 홈으로 돌아온다. 취소·실패로 `/?login=failed`에 돌아오면 모달에서 오류를 안내하고 재시도를 제공한다. 로그인 전에 선택한 보호 동작은 자동으로 실행하지 않는다.

로그인한 사용자는 같은 버튼으로 계정 메뉴를 연다. 홈과 도감에서는 기존 세션에서 가져온 이름과 사진을 사용하고 메뉴에서 로그아웃할 수 있다. 잔액은 경기장 메뉴에서만 표시한다. 홈이나 도감에서 로그아웃하면 게스트로 홈을 연다. 로그아웃 실패 시 메뉴에서 다시 시도할 수 있다. 다른 탭의 세션 변경과 뒤로가기로 홈이나 도감에 복귀할 때도 계정 표시를 갱신한다.

홈은 인증 후 복귀 시 다른 탭에 세션 갱신을 알린다. 도감은 이 알림을 수신하되 도감을 열었다는 이유로 다른 탭에 갱신을 요청하지 않는다. 도감은 세션 확인에 실패해도 공개 명단과 확정 전적을 조회할 수 있다. 세션의 이름과 사진은 계정 메뉴에서만 사용한다. 도감 진입·정렬·상세 열기는 경기 SSE에 연결하지 않으며, 지갑·개인 베팅 조회나 구제·출석 지급을 시작하지 않는다.

Better Auth가 Google OAuth와 PostgreSQL 세션을 처리한다. Google 계정은 승인 코드 콜백에서 `sub`로 식별하며 이메일이 같아도 계정을 자동 연결하지 않는다. 직접 ID 토큰 로그인과 이메일·비밀번호 로그인은 비활성화되어 있다. 로그아웃은 DB 세션을 삭제한 뒤 쿠키를 만료시킨다. 삭제에 실패하면 쿠키를 유지하고 재시도 안내를 표시한다.

## 로컬 개발 설정

`.env.example`을 참고해 `.env.local`에 아래 값을 설정한다. DB URL, 인증 서명 비밀, Google 클라이언트 비밀은 서버에서만 사용한다.

| 변수 | 설정 |
| --- | --- |
| `DATABASE_URL` | 로컬 PostgreSQL 연결 URL |
| `BETTER_AUTH_URL` | 브라우저에서 여는 앱 origin. 기본 개발 주소는 `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`로 생성한 서명 비밀 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth 웹 애플리케이션의 클라이언트 ID와 비밀 |
| `ADMIN_EMAILS` | 관리자 Google 이메일의 쉼표 구분 목록. 비워 두면 관리자 권한을 부여하지 않는다 |

1. Google OAuth 웹 클라이언트에 `${BETTER_AUTH_URL}/api/auth/callback/google`을 승인된 리디렉션 URI로 등록한다. `BETTER_AUTH_URL`에는 경로 없이 origin을 설정한다. 기본 개발 콜백은 `http://localhost:3000/api/auth/callback/google`이며 스킴, 호스트, 포트가 브라우저 주소와 일치해야 한다. `/auth/return`은 앱 내부 복귀 경로다.
2. 로컬 PostgreSQL을 시작하고 `pnpm db:migrate`를 실행한다. Drizzle이 `user`, `session`, `account`, `verification` 인증 테이블과 게임 별칭을 분리해 저장하는 `player_profile` 등을 생성한다. 같은 명령을 재실행하면 아직 적용되지 않은 마이그레이션만 실행한다.
3. `pnpm dev`로 앱을 실행하고 `BETTER_AUTH_URL`에 설정한 주소를 연다. Google 자격증명 없이도 공개 페이지를 열고 빌드할 수 있다. 인증 설정이 빠지면 인증 API는 고정된 503 응답을 돌려주고 모달은 일반 재시도 메시지를 보여 준다.

## 서버 권한 검사

가입·재로그인 시 Google이 검증한 이메일을 `ADMIN_EMAILS`와 비교해 저장 역할을 동기화한다. 비교할 때 양쪽의 앞뒤 공백과 대소문자 차이를 무시한다. `/admin`에 접근하려면 유효한 DB 세션, 저장된 `admin` 역할, 검증된 이메일, 현재 허용 목록 등재가 모두 필요하다.

배포 환경에서 변경한 `ADMIN_EMAILS`를 앱 프로세스에 반영하면, 목록에서 빠진 사용자의 첫 관리자 요청부터 `/admin`은 404를 반환한다. 같은 세션으로 일반 로그인 기능은 계속 이용할 수 있다. 기존 일반 사용자에게 관리자 역할을 부여하려면 목록 변경을 반영한 뒤 Google로 다시 로그인한다.

서버에서 일반 인증이 필요한 요청에는 `getAuthenticatedSession`, 관리자 화면과 쓰기에는 `getAdminSession`을 사용한다. 두 함수 모두 요청 헤더에서 DB 세션을 확인한다. 호출 측에서 세션이 없으면 보호 동작을 중단한다. 관리자 화면은 게스트와 일반 유저에게 404를 반환한다.

## 본인 프로필

- `GET /api/profile`과 `POST /api/profile`은 매 요청에서 Better Auth DB 세션으로 소유자를 정한다. 관리자도 본인만 조회·변경할 수 있다. 쿼리 매개변수와 사용자 ID를 받지 않으며 성공·실패 응답 모두 `Cache-Control: private, no-store`를 사용한다.
- 첫 조회 때 미설정 계정에 기본 별칭을 발급한다. 성공 응답의 `publicProfile`에는 `nickname`과 기본 픽셀 아바타를 뜻하는 `avatar` 값 `"default"`만 담는다. 본인용 `scope`, 세션 만료 일시 `expiresAt`, 기본 별칭 여부 `isDefault`, 다음 변경 가능 일시 `nextChangeAt`은 공개 객체 밖에 둔다. 일시는 UTC ISO 8601 문자열이며 최초 설정 전 `nextChangeAt`은 `null`이다.
- 저장은 `BETTER_AUTH_URL`과 같은 출처에서 현재 세션의 `scope`를 `X-Wallet-Scope` 헤더로 보내고 JSON 객체에 `nickname` 한 필드만 담는다. 지갑·베팅과 같은 세션 구분값을 사용한다. [닉네임 규칙](./treadmill-arena-prd.md#37-공개-프로필과-수집품-prd-public-profile-prd-collection)을 적용하고 저장 후 조회와 같은 형식으로 응답한다. 응답을 잃으면 다시 조회해 결과를 확인한다.
- 요청 오류·필수 헤더 누락은 400(`INVALID_REQUEST`), 닉네임 형식·예약어·비속어 위반은 각각 400(`INVALID_NICKNAME`, `RESERVED_NICKNAME`, `PROHIBITED_NICKNAME`)이다. 미인증·만료는 401, 다른 출처의 저장은 403이다.
- 세션 변경은 409(`SESSION_CHANGED`), 중복은 409(`NICKNAME_TAKEN`), 변경 기간 제한은 409(`NICKNAME_COOLDOWN`과 `nextChangeAt`)이다. 장애 시 503(`PROFILE_UNAVAILABLE`)을 반환한다. 다른 계정 정보와 내부 오류는 포함하지 않는다.

## 개발 검증

격리 PostgreSQL에서 발급한 Better Auth 테스트 세션으로 로그인 표시, 로그아웃, 이전 쿠키 거부를 확인할 수 있다. 실제 Google 가입·재로그인 검증에는 등록된 콜백과 Google 테스트 계정이 필요하다. 그 환경에서 동일 계정으로 다시 로그인한 뒤 `account`의 Google 연결이 동일한 `sub`를 유지하는지와 검증된 이메일 및 허용 목록에 맞는 역할이 저장되는지 확인한다.
