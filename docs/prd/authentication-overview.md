# 인증과 권한

홈(`/`), 경기장(`/arena`), 레이서 도감(`/racers`), 상점(`/shop`), 랭킹(`/rankings`)은 게스트에게도 공개된다. 홈은 세션 조회와 별도로 중계와 ‘경기장 입장하기’ 링크를 제공한다. 비로그인으로 확인되면 로그인 버튼을 표시한다. 세션 조회 오류 시 계정 재조회 버튼을 제공하고 공개 관전은 유지한다. 로그인한 채 홈을 열어도 지갑·개인 베팅을 조회하거나 출석·구제 지급을 시작하지 않는다.

공용 헤더에서 설정 오른쪽의 계정 아이콘을 누르면 게스트에게 Google 로그인 모달이 열린다. 성공하면 `/auth/return`을 거쳐 홈으로 돌아온다. 취소·실패로 `/?login=failed`에 돌아오면 모달에서 오류를 안내하고 재시도를 제공한다. 로그인 전에 선택한 보호 동작은 자동으로 실행하지 않는다.

로그인한 사용자는 같은 버튼으로 계정 메뉴를 연다. 홈과 도감에서는 기존 세션에서 가져온 이름과 사진을 사용하고 메뉴에서 로그아웃할 수 있다. 잔액은 경기장 메뉴에서만 표시한다. 홈이나 도감에서 로그아웃하면 게스트로 홈을 연다. 로그아웃 실패 시 메뉴에서 다시 시도할 수 있다. 다른 탭의 세션 변경과 뒤로가기로 홈이나 도감에 복귀할 때도 계정 표시를 갱신한다.

홈은 인증 후 복귀 시 다른 탭에 세션 갱신을 알린다. 도감은 이 알림을 수신하되 도감을 열었다는 이유로 다른 탭에 갱신을 요청하지 않는다. 도감은 세션 확인에 실패해도 공개 명단과 확정 전적을 조회할 수 있다. 세션의 이름과 사진은 계정 메뉴에서만 사용한다. 도감 진입·정렬·상세 열기는 경기 SSE에 연결하지 않으며, 지갑·개인 베팅 조회나 구제·출석 지급을 시작하지 않는다.

Better Auth가 Google OAuth와 PostgreSQL 세션을 처리한다. Google 계정은 승인 코드 콜백에서 `sub`로 식별하며 이메일이 같아도 계정을 자동 연결하지 않는다. 직접 ID 토큰 로그인과 이메일·비밀번호 로그인은 비활성화되어 있다. 로그아웃은 DB 세션을 삭제한 뒤 쿠키를 만료시킨다. 삭제에 실패하면 쿠키를 유지하고 재시도 안내를 표시한다.

Google 가입 시 사용자와 계정 연결을 저장한 뒤 Better Auth의 `session.create.before`에서 [게임 닉네임](../../src/shared/nickname/profile.server.ts)을 확인한다. 프로필이 없는 신규·기존 계정에만 검수된 형용사와 동물 또는 식물 이름, `#`과 세 자리 번호로 된 고유 별칭을 저장한다. 자동 발급 시 `changed_at`은 비워 두며 첫 직접 설정은 즉시 가능하다. 직접 설정한 이름과 기존 `관객#12345678` 형식도 재로그인 때 그대로 사용한다.

동시 생성 시 같은 계정에 먼저 저장된 이름을 사용한다. 다른 계정이 선점한 후보는 다시 뽑는다. 다섯 번 안에 발급하지 못하거나 DB 오류가 나면 새 세션을 만들지 않는다. 이미 저장된 계정과 닉네임은 다음 로그인 시 재사용한다.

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

### 로컬 테스트 계정

`pnpm dev:tools`로 검증한 로컬 PostgreSQL과 루프백 주소에서만 상단 개발 도구의 **계정** 탭을 사용할 수 있다. `BETTER_AUTH_SECRET`은 앞뒤 공백을 제외하고 32자 이상이어야 한다. Google 키가 없어도 **새 일반 계정**이나 **새 관리자**를 누르면 무작위 게임 닉네임을 발급하고 Better Auth 세션으로 로그인한다. Google 키가 있으면 기존 로그인도 사용할 수 있다. Google 계정으로 로그인한 경우에는 계정 메뉴에서 먼저 로그아웃한다.

**기존 테스트 계정**에서 닉네임과 역할을 확인하고 **전환**을 누르면 기존 기록으로 돌아간다. 활성 상태인 조작용 계정만 표시한다. 역할을 바꾸려면 다른 계정을 선택한다. 전환과 로그아웃은 이전 DB 세션을 폐기하고 같은 브라우저의 페이지와 경기 중계를 다시 연결한다. 도구를 끄거나 재시작하면 이전 실행에서 발급한 쿠키로는 로그인할 수 없다. 계정과 게임 기록은 로컬 DB에 남는다.

서버는 테스트 세션이 현재 실행에서 발급됐는지, 계정이 여전히 등록되어 있고 저장된 역할이 일치하는지 검사한다. 테스트 관리자는 등록된 테스트 계정에만 관리자 조치를 할 수 있다. 쓰기 트랜잭션 안에서 처리자와 대상의 등록 상태를 다시 확인한다. Google 계정에는 아래 허용 목록 규칙을 계속 적용한다.

## 서버 권한 검사

Google 가입·재로그인 시 검증된 이메일을 `ADMIN_EMAILS`와 비교해 저장 역할을 동기화한다. 비교할 때 양쪽의 앞뒤 공백과 대소문자 차이를 무시한다. `/admin`에 접근하려면 유효한 DB 세션, 저장된 `admin` 역할, 검증된 이메일, 현재 허용 목록 등재가 모두 필요하다. 로컬 테스트 관리자에게는 위의 등록 검사를 적용한다.

배포 환경에서 변경한 `ADMIN_EMAILS`를 앱 프로세스에 반영하면, 목록에서 빠진 사용자의 첫 관리자 요청부터 `/admin`은 404를 반환한다. 같은 세션으로 일반 로그인 기능은 계속 이용할 수 있다. 기존 일반 사용자에게 관리자 역할을 부여하려면 목록 변경을 반영한 뒤 Google로 다시 로그인한다.

서버에서 일반 인증이 필요한 요청에는 `getAuthenticatedSession`을 사용한다. `/admin`과 `/api/admin/*`의 모든 조회·변경에는 요청마다 `getAdminSession`으로 현재 DB 세션과 계정 종류별 관리자 조건을 확인한다. 게스트·일반 회원·권한 해제 계정에는 입력 검사와 업무 데이터 조회에 앞서 동일하게 404를 반환한다.

## 관리자 조회

성공과 실패 모두 `Cache-Control: private, no-store`를 사용한다. API는 권한이 없으면 404(`NOT_FOUND`), 잘못된 필터·커서에는 400(`INVALID_REQUEST`), 조회 실패에는 503(`ADMIN_UNAVAILABLE`)을 반환한다. 권한을 잃으면 기존 조회 결과와 조정 확인 상태를 버린다.

- `GET /api/admin/overview`는 현재 웹 프로세스의 관전 연결 수, 표시 좌석 수와 정원, 경기 단계·라운드·베팅 참여자 수와 서버 시각을 읽는다. 관전 연결을 추가하지 않는다. 경기 대기 중 라운드와 참여자 수는 `null`이다.
- `GET /api/admin/users`는 `q`로 공개 닉네임 일부 또는 고유 ID를 검색한다. `userId`만 보내면 해당 계정 한 명을 다시 확인한다. 최대 20명의 고유 ID·공개 닉네임·현재 잔액과 추가 결과 여부만 반환한다. 프로필이 없으면 닉네임은 `null`이다.
- `GET /api/admin/points`는 기간 전체의 유형별 금액과 순변동을 십진 정수 문자열로 제공한다. 상세 내역의 회원·라운드·거래 유형 필터는 합계를 바꾸지 않는다. `GET /api/admin/logs`는 사건별 상세와 함께 [수집 시작과 보존 범위](./race-lifecycle-overview.md#운영-기록과-보존)를 제공한다. 로그인·시스템 사건은 발생 후 720시간부터 정리 전이라도 조회에서 제외한다.
- 두 목록은 `period=today|week|custom|all`을 받는다. 기본값은 포인트는 오늘, 로그는 전체다. 최근 7일은 한국 시각 오늘을 포함한다. 지정 기간은 `start`와 `end`를 YYYY-MM-DD로 보내며 양 끝 날짜를 포함한다. `userId`·`round`·`pointType`과 로그의 `category`를 함께 적용한다. [응답 형식과 분류](../../src/entities/admin/types.ts)에 따라 발생 시각·고유 키 내림차순으로 기본 50건, 최대 100건(`limit`)씩 받는다. 같은 조건에서 `nextCursor`를 `cursor`로 보내면 첫 기준 시각을 유지한다. 상세 필터 변경 시 커서를 버리고 기존 `asOf`를 보내면 기간과 합계의 기준 시각을 유지한다. 새로고침 시 두 값을 모두 생략한다.
- 운영 로그에는 세션·인증값, 이메일·접속 정보, 요청 본문과 광고 문구, 내부 오류 원문을 보내지 않는다. 거래 사유는 유형별 고정 문구를 사용한다. 관리자 조치의 처리자·대상·사유·시각·변경 전후 값은 관리자 전용 상세에 연결한다. 일반 사용자용 프로필·지갑·업적 API는 관리자에게도 본인 범위만 허용한다.

## 본인 프로필

- `GET /api/profile`과 `POST /api/profile`은 매 요청에서 Better Auth DB 세션으로 소유자를 정한다. 관리자도 본인만 조회·변경할 수 있다. 쿼리 매개변수와 사용자 ID를 받지 않으며 성공·실패 응답 모두 `Cache-Control: private, no-store`를 사용한다.
- 로그인 시 발급한 이름을 읽는다. 이전 세션에 프로필이 없는 경우에만 같은 발급 규칙으로 보완한다. 조회와 저장 응답의 `publicProfile`에는 `nickname`, 장착 아바타 ID `avatar`와 착용 중일 때만 칭호 ID `title`을 담는다. 기본 헬멧은 `"default"`다. 닉네임 변경은 장착 상태에 영향을 주지 않는다. 본인용 `scope`, 세션 만료 일시 `expiresAt`, 기본 별칭 여부 `isDefault`, 다음 변경 가능 일시 `nextChangeAt`은 공개 객체 밖에 둔다. 일시는 UTC ISO 8601 문자열이며 최초 설정 전 `nextChangeAt`은 `null`이다.
- 저장은 `BETTER_AUTH_URL`과 같은 출처에서 현재 세션의 `scope`를 `X-Wallet-Scope` 헤더로 보내고 JSON 객체에 `nickname` 또는 `rankingsPublic` 한 필드만 담는다. 지갑·베팅과 같은 세션 구분값을 사용한다. [닉네임 규칙](./treadmill-arena-prd.md#37-공개-프로필과-수집품-prd-public-profile-prd-collection)을 적용하고 저장 후 조회와 같은 형식으로 응답한다. 응답을 잃으면 다시 조회해 결과를 확인한다.
- `rankingsPublic`은 본인 응답의 최상위 boolean이다. 기존 계정과 신규 계정 모두 기본값은 `true`다. `{"rankingsPublic":false}`로 공개를 끄고 `true`로 다시 켠다. 저장 직전 세션을 다시 확인한다. 저장 실패 시 이전 값을 유지하고, 응답이 유실되면 GET으로 확인한다. 같은 값을 반복 저장해도 닉네임 변경 가능 시각·전적·잔액·장착 상태가 바뀌지 않는다.
- 요청 오류·필수 헤더 누락은 400(`INVALID_REQUEST`), 닉네임 형식·예약어·비속어 위반은 각각 400(`INVALID_NICKNAME`, `RESERVED_NICKNAME`, `PROHIBITED_NICKNAME`)이다. 미인증·만료는 401, 다른 출처의 저장은 403이다.
- 세션 변경은 409(`SESSION_CHANGED`), 중복은 409(`NICKNAME_TAKEN`), 변경 기간 제한은 409(`NICKNAME_COOLDOWN`과 `nextChangeAt`)이다. 장애 시 503(`PROFILE_UNAVAILABLE`)을 반환한다. 다른 계정 정보와 내부 오류는 포함하지 않는다.

## 공개 랭킹과 내 기록

- `GET /api/rankings`는 로그인 없이 이용한다. `category`는 `hitRate`(기본값)·`streak`·`achievements`·`cheers`, `period`는 `week`(기본값)·`month`·`all` 중 하나다. `page`는 1부터 시작하며 기본값은 1이다. 모든 응답은 `Cache-Control: private, no-store`를 사용한다.
- [응답 형식](../../src/shared/rankings.ts)은 요청 부문·기간·페이지, `pageSize`(20), 집계 시작 `startsAt`(전체는 `null`), 기준 `asOf`(UTC ISO 8601), 불투명한 집계 버전 `version`, 공개 자격을 갖춘 인원 `total`, 공개 목록 `items`, 본인 요약 `me`로 구성한다. 공개 행에는 `nickname`, `avatar`, 착용 시에만 `title`, 공동 등수 `rank`와 부문 기록 `score`를 담는다. 적중률은 0~1 값이며 이 부문에만 `wins`와 `losses`를 추가한다. 잔액·거래·베팅 대상과 금액·계정 ID·이메일·Google 사진은 보내지 않는다.
- `me`는 게스트에게 `null`이다. 유효한 DB 세션의 본인에게만 같은 형식의 기록과 상태 `status`(`ranked` 진입, `unranked` 조건 미달, `empty` 기록 없음, `private` 공개 제외), 동점 안의 순서를 포함한 1부터의 위치 `position`, 자격까지 남은 횟수 `remaining`을 제공한다. 기록이 없으면 `score`는 `null`이고, 공개 순위에 들지 않으면 등수와 위치가 모두 `null`이다. 계정이 바뀌면 이전 응답과 본인 상태를 버린다.
- 페이지 이동 시 첫 응답의 `asOf`와 `version`을 함께 보낸다. 새 조회에는 현재 공개 설정을 적용한다. 기간 전환, 공개 변경이나 지연 반영으로 집계가 달라지면 409(`RANKINGS_CHANGED`)를 반환한다. 이때 이전 목록을 버리고 두 값을 생략해 첫 페이지를 다시 조회한다. 잘못된 매개변수는 400(`INVALID_REQUEST`), 조회 장애는 503(`RANKINGS_UNAVAILABLE`)이다.

## 본인 업적과 달성 알림

- `GET /api/achievements`는 현재 DB 세션의 본인에게만 `scope`, `expiresAt`, 전체와 분류별 달성 수·총수(`overall`, `categories`), 업적 목록 `items`, 대표 ID 배열 `featured`를 반환한다. 각 항목에 현재 값 `current`, 목표 `target`, 조건과 보상, 최초 달성 시각 `completedAt`(미달성 시 `null`), 전체 가입 계정 대비 달성 비율 `earnedPercent`(0~100)를 담는다. 미달성 히든은 `{"category":"hidden","locked":true}`만 보낸다.
- `POST /api/achievements`는 같은 출처에서 현재 세션의 `X-Wallet-Scope`와 JSON 본문이 필요하다. 성공 응답에는 조회와 같은 세션 구분값과 만료 시각을 포함한다. 읽기와 쓰기 모두 쿼리 매개변수, 계정 지정 및 임의 진행도·보상 입력을 받지 않는다. 관리자의 권한도 동일하다. 성공과 실패 모두 `Cache-Control: private, no-store`를 적용한다.
- `{"action":"feature","ids":["prophet","intuition"]}`은 본인이 달성한 서로 다른 업적 0~3개로 대표 목록을 한 번에 교체한다. 빈 배열은 전체 해제다. 성공하면 저장 순서대로 `featured`를 반환한다. 중복·초과·미달성·알 수 없는 ID는 모두 400(`INVALID_REQUEST`)이며 이전 목록을 유지한다.
- `{"action":"claim"}`은 가장 오래된 미확인 알림 하나를 30초간 선점한다. 대상이 없거나 이미 선점 중이면 `notification`은 `null`이다. 선점하면 `id`, `claimToken`, `claimExpiresAt`, 모든 보상이 포함된 `achievement`를 받는다. 표시한 뒤 `{"action":"ack","id":"…","claimToken":"…"}`으로 확인한다. 동일한 확인을 반복해도 `acknowledged`는 `true`이며 다시 알리지 않는다. 표시 확인 없이 기한이 지나면 재선점할 수 있다. 재선점 이전의 토큰이나 다른 계정의 알림은 409(`CLAIM_CHANGED`)로 거부한다.
- 미인증·만료·세션 삭제는 401(`LOGIN_REQUIRED`), 다른 출처의 쓰기는 403(`INVALID_ORIGIN`), 세션 교체는 409(`SESSION_CHANGED`), 장애는 503(`ACHIEVEMENTS_UNAVAILABLE`)이다. 세션이 바뀌면 이전 계정의 목록과 알림, 선점 정보를 버린다.

## 상점과 본인 보관함

- `GET /shop/account`는 계정 메뉴 전용으로 세션과 일치하는 X-Wallet-Scope가 필요하다. 본인 이름과 사진, scope와 만료 시각만 비공개·저장 금지 응답으로 돌려준다. 상점 진입 시 베팅 내역을 가져오지 않는다.

- 상점은 서버에서 공개 상품 135종만 전달한다. 게스트도 조합을 미리 볼 수 있다. 구매나 장착을 시도하면 로그인 모달을 열고 로그인 후에는 사용자가 동작을 다시 선택한다. 상점 진입으로 경기 중계, 출석·구제, 베팅이나 다른 탭의 세션 갱신을 시작하지 않는다.
- `GET /api/collection`은 DB 세션으로 확인한 본인에게만 `scope`, `expiresAt`(UTC ISO 8601), 잔액 `points`, 무료 4종을 포함한 보유 ID 배열 `owned`, 장착 ID 쌍 `equipped`를 반환한다. 기본값은 `{"avatar":"default","title":null}`이다. 잔액·보유·장착은 한 시점의 값이다. 관리자의 조회 범위도 같다.
- 상점 목록 밖의 획득 보상은 보관함의 `owned`에 포함하고 본인 전용 `extraItems`로 외형과 조건을 제공한다. 추가 항목이 없으면 이 필드를 생략한다. 히든 보상은 본인의 최초 달성 기록과 소유를 모두 확인한다. 관리자가 해당 업적을 OFF로 전환해도 획득한 보상의 소유와 장착은 유지된다. 미출시 상품과 획득한 적 없는 히든은 비공개 ID로 처리한다. 공개 관중석에서는 히든 장착 외형을 불투명한 표시 ID와 중립적인 이름으로 표시한다. 실제 상품 ID·조건·표시 ID의 연결은 획득자에게만 제공한다.
- `POST /api/collection`은 같은 출처에서 `X-Wallet-Scope`에 현재 세션 구분값을 담아 아래 JSON 형식 중 하나로 요청한다. 첫 조회 이후에는 GET에도 같은 헤더를 사용할 수 있다. 쿼리 매개변수, 계정 ID, 역할, 임의 차감액 등 추가 필드는 허용하지 않는다. 모든 응답은 `Cache-Control: private, no-store`를 사용한다.

| 동작 | 요청 예시 | 성공 시 반영 |
| --- | --- | --- |
| 구매 | `{"action":"buy","itemId":"avatar-tycoon","expectedPrice":400}` | 확인한 가격과 서버 판매가가 일치해야 한다. 최초 구매에만 차감하고 해당 종류를 착용한다. |
| 장착 | `{"action":"equip","itemId":"default"}` | 보유한 상품의 슬롯만 바꾼다. 판매가 끝나도 사용할 수 있다. |
| 칭호 해제 | `{"action":"clearTitle"}` | 아바타를 유지하고 칭호만 지운다. |

- POST 성공 응답은 조회 결과에 `purchased`를 추가한다. 신규 결제에만 `true`다. 업적 전용 보상은 보유 여부와 무관하게 판매하지 않는다. 이미 구매한 상점 상품을 재구매하면 차감이나 재장착 없이 현재 상태를 반환한다. 응답을 잃으면 다시 조회한다.
- 잘못된 입력·비공개 ID·필수 헤더 누락은 400(`INVALID_REQUEST`), 미인증·세션 삭제·만료는 401(`LOGIN_REQUIRED`), 다른 출처의 쓰기는 403(`INVALID_ORIGIN`), 장애는 503(`COLLECTION_UNAVAILABLE`)이다. 쓰기를 확정하기 직전에 세션을 다시 잠가 확인하며 취소된 경우 거래 전체를 되돌린다.
- 409는 세션 변경(`SESSION_CHANGED`), 가격 변경(`PRICE_CHANGED`), 판매 종료·업적 전용(`NOT_FOR_SALE`), 잔액 부족(`INSUFFICIENT_POINTS`), 미보유 장착(`NOT_OWNED`)을 구분한다. 가격이 바뀌면 목록을 갱신하고 다시 동의를 받는다. 로그아웃·만료·계정 교체 시 이전 계정의 상태와 늦게 도착한 응답을 버린다.

## 개발 검증

격리 PostgreSQL에서 발급한 Better Auth 테스트 세션으로 로그인 표시, 로그아웃, 이전 쿠키 거부를 확인할 수 있다. 실제 Google 가입·재로그인 검증에는 등록된 콜백과 Google 테스트 계정이 필요하다. 그 환경에서 동일 계정으로 다시 로그인한 뒤 `account`의 Google 연결이 동일한 `sub`를 유지하는지와 검증된 이메일 및 허용 목록에 맞는 역할이 저장되는지 확인한다.
