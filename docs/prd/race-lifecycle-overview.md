# 자동 경주 실행과 복구

독립 Node 프로세스가 PostgreSQL의 경기 상태를 약 100ms 간격으로 확인한다. 웹 앱을 빌드하거나 관전 페이지에 접속해도 실행기가 시작되지 않는다. 관전자가 없어도 편성, 마감, [물리 계산과 리플레이 생성](./race-simulation-overview.md), 게시, 출발, 결과 확정과 다음 편성을 반복한다.

## 실행 준비

Node.js 22.13 이상 22.x와 pnpm 10, PostgreSQL 17, S3 호환 버킷을 준비한다. 프로젝트 루트에서 `.env.example`을 참고해 환경변수를 설정한다. `pnpm race:run`은 `.env`와 `.env.local`이 있으면 순서대로 읽는다. 같은 키는 셸에서 내보낸 값이 가장 우선하고 파일 중에는 `.env.local`이 우선한다.

| 환경변수 | 용도 |
| --- | --- |
| `DATABASE_URL` | 마이그레이션, 기본 레이서 시드, 실행기와 웹 앱이 함께 사용하는 PostgreSQL 연결 문자열 |
| `RACE_S3_ENDPOINT` | 버킷을 제외한 S3 호환 API 주소. 실행기는 경로 방식으로 버킷 이름을 붙인다. |
| `RACE_S3_BUCKET`, `RACE_S3_REGION` | 미리 만든 버킷 이름과 서명 리전 |
| `RACE_S3_ACCESS_KEY_ID`, `RACE_S3_SECRET_ACCESS_KEY` | 실행기에서만 사용하는 쓰기 자격증명. 버킷의 `races/` 아래 PUT을 허용한다. |
| `RACE_PUBLIC_BASE_URL` | 버킷 루트에 대응하는 공개 HTTP(S) 기준 주소. 인증 정보와 쿼리 문자열을 넣지 않는다. |

예를 들어 쓰기 주소가 `http://127.0.0.1:9000`이고 버킷이 `treadmill`이면 공개 주소로 `http://127.0.0.1:9000/treadmill/`을 사용할 수 있다. 공개 경로는 실행기와 관전자 양쪽에서 리디렉션이나 서명 없이 객체를 읽을 수 있어야 한다. 버킷 목록과 쓰기는 공개하지 않는다. 다른 출처에서 관전한다면 웹 앱 출처에 GET을 허용하는 CORS를 설정한다. 서버 설정이나 예외 원문을 브라우저로 보내지 않는다.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:seed:racers
pnpm build:race
pnpm race:run
```

일반 `pnpm build`에도 실행기와 워커 컴파일이 포함된다. 빌드된 진입점은 `out/race/features/race-lifecycle/main.js`다. `out/race`의 디렉터리 구조와 운영 의존성을 유지한다. 코드가 바뀌면 다시 빌드한 뒤 실행기를 재시작한다.

## 기존 경기 데이터 전환

1. 웹 앱과 실행기를 중단하고 DB 백업을 확보한다. 기존 경기와 게시 파일을 유지한 채 `pnpm db:migrate`를 실행한다.
2. 마이그레이션은 `props`를 `racers`로, 출전과 우승 열을 각각 `race_entries.racer_id`, `races.winner_racer_id`로 바꾸고 제약과 인덱스 이름을 맞춘다. 카탈로그와 출전 스냅샷에서 로컬 모델·썸네일의 `/props/base/` 접두사만 `/racers/base/`로 고친다. 외부 주소와 게시된 리플레이 URL은 유지한다.
3. `prepared_result`에서 출전 순서는 `racerIds`, 순위·탈락·낙하의 각 항목은 `racerId`로 저장한다. 두 표기의 ID가 다르거나 DB 이름이 충돌하면 트랜잭션이 롤백된다. 중단 상태에서 원인을 해소하고 같은 명령을 재실행한다.
4. 레이서 ID, 출전 및 우승 수, 순위와 시각이 유지되는지 확인한 뒤 새 빌드의 웹 앱과 실행기를 재시작한다. 예약된 경기는 저장된 시각과 결과로 이어 간다.

## 마감과 게시

- 제작자가 없는 READY 기본 레이서가 8종 미만이면 경기 행을 만들지 않고 기다린다. 후보가 충분하면 다섯 트랙 중 하나와 중복 없는 출전자 8종을 뽑는다. 난투는 후보 수에 따라 8~10종을 뽑는다. 출전 순서, 물리 입력, 트랙 설정과 비공개 시드를 저장한다.
- 편성 60초 뒤 마감 시각 T부터 접수를 닫고 계산을 시작한다. DB에서 시도 권한을 얻은 실행기만 트랜잭션 밖에서 워커를 호출한다. 첫 시도는 T+4초까지, 재시도는 T+14초까지 채택할 수 있다. 일찍 실패하면 같은 입력으로 즉시 한 번 재시도한다. SDK 자체 재시도는 끈다.
- 워커 설정과 편성, v1 디코더로 읽은 출전 순서와 종료 틱, 순위·탈락·낙하 기록을 대조한다. 시도마다 새 무작위 경로 `races/<UUID>/`에 `replay.gz`와 `falls.json`을 쓴다. 전자는 `application/gzip`인 v1 파일이고 후자는 `racerIds`, `endTick`, `falls`를 담은 JSON 객체다. 공개 파일에는 `racerIds`와 같은 `propIds`를 함께 싣고 각 낙하의 `racerId`와 같은 `propId`도 제공한다. 표본과 순서는 워커 결과를 유지한다. 공개 서버에서 두 파일에 별도 HTTP 압축이나 변환을 적용하지 않는다.
- 인증 없는 공개 GET 두 건이 모두 200을 반환하고 본문이 각각 원본과 바이트 단위로 일치해야 한다. 실행기는 한 파일이라도 실패하거나 기한이 지나면 해당 시도의 주소를 채택하지 않는다. DB 잠금 뒤 시각으로 기한을 다시 확인한 다음 두 주소와 출발 예약을 함께 저장한다. 출발은 T+3초와 채택 1초 뒤 중 늦은 시각이다. 정상 출발은 T+3~5초, 재시도해도 T+15초 이내다.
- 출발부터 워커의 관전 길이만큼 재생한다. 60초 이후 물리 시간은 세 배속으로 진행해 관전은 최대 70초다. 마지막 낙하가 남아 있어도 종료 시각에 순위와 전적을 함께 확정하고 결과를 15초간 표시한다. 두 번째 실패 또는 최종 기한 만료 시 `CANCELLED`와 전액 환불 대상 사유를 저장하고 15초 뒤 다음 경기를 편성한다. 취소 경기에는 우승과 전적이 없다. 실제 환불과 지급은 별도 원장 처리 범위다.

## 중단과 복구

1. 정상 중단은 실행기에 SIGINT 또는 SIGTERM을 보낸다. 실행기가 진행 중인 워커와 전송을 중단하고 DB 연결을 닫는다. 장애를 조사할 때도 실행기를 먼저 중단하고 경기와 전적 행을 보존한다.
2. DB 연결·쿼리 실패 시 실행기가 연결을 닫고 1초 후 재연결한다. 시작 시 설정 오류라면 환경변수와 버킷 권한, 공개 경로, 최신 빌드를 확인한다. 게시 실패가 반복되면 공개 GET의 응답 코드, 압축 설정과 원본 바이트를 확인한다.
3. 같은 DB로 `pnpm race:run`을 다시 실행한다. 마감은 유지되며 미완료 시도는 저장된 만료까지 기다린다. 남은 기회가 있을 때만 다음 시도를 시작한다. 이미 출발이 예약된 경기는 다시 계산하지 않는다. 종료가 지났으면 원래 결과와 전적을 한 번만 확정한다. 결과나 취소의 15초 표시 기간까지 지났으면 현재 시점의 새 경기 하나를 편성한다.
4. 실패한 시도의 부분 객체는 앱이 참조하지 않는다. 저장소 수명 정책으로 정리하되 관전과 결과 제공에 필요한 객체는 유지한다. 게시 뒤 외부 저장소에서 유실된 객체를 실행기가 재생성하지 않는다. 복구를 위해 시도 횟수나 마감을 초기화하거나 운영 DB에 자동 역마이그레이션을 적용하지 않는다.

## 현재 경기와 실시간 중계

로그인 없이 `GET /api/races/current`로 현재 상태 하나를 JSON으로 읽는다. `GET /api/races/events`는 SSE 연결 직후 같은 형식의 전체 상태를 `race` 이벤트로 보내고 이후 공개 상태가 바뀔 때마다 다시 보낸다. 첫 메시지로 바로 관전에 합류할 수 있다.

```sh
curl -i http://localhost:3000/api/races/current
curl -N -H 'Last-Event-ID: 1.2' http://localhost:3000/api/races/events
```

`serverTime`과 모든 시각은 DB 기준 UTC ISO 8601 문자열이다. `raceId`는 경기 식별자이고 SSE의 `id`는 `roundNumber.sequence`다. 두 숫자를 차례로 비교하면 여러 응답 중 최신 상태를 구분할 수 있다. 중간 단계는 건너뛸 수 있다. 재접속하면 `Last-Event-ID`에 관계없이 첫 메시지에서 현재 상태와 서버 시각을 다시 얻는다.

| sequence | status | 공개 내용 |
| --- | --- | --- |
| 1 | BETTING | `bettingOpen`이 참이다. `bettingEndsAt`과 트랙 설정 `track`, 레인 순서의 `entries`에 레이서 ID·모델·스탯을 담는다. |
| 2 | LOCKED | 마감 정각부터 `bettingOpen`은 거짓이다. 준비 중에는 재생 주소가 없다. |
| 3 | LOCKED | 게시 후 `raceStartsAt`, `raceEndsAt`, `timing`, `replayUrl`, `fallsUrl`, `eliminations`가 추가된다. 두 파일을 미리 내려받는다. |
| 4 | RACING | 출발 시각부터 같은 자료를 재생한다. 종료가 지나도 결과 확정까지 마지막 틱에 머문다. |
| 5 | RESULT | 종료 후 확정한 `winnerRacerId`와 순위순 `rankings`를 재생 자료와 함께 제공한다. |
| 5 | CANCELLED | `cancelledAt`, `cancelReason`, `refund` 값 `FULL`을 제공한다. 재생 자료와 순위는 없다. |
| 6 | WAITING | 후보 부족 등으로 편성을 기다리거나 결과·취소 표시 기간이 지났다. `raceId`는 null, `roundNumber`는 직전 번호 또는 최초 편성 전 0이다. |

현재 상태 조회와 SSE 모두 `entries`, `eliminations`, `rankings`의 항목마다 `racerId`와 같은 값의 `propId`를 보낸다. 두 우승 키 `winnerRacerId`와 `winnerPropId`는 `RESULT`에서만 같은 값으로 제공한다. 결과 확정 전이나 취소된 경기에는 순위와 우승 키를 모두 생략한다.

예를 들어 재접속 시 `serverTime`에서 `raceStartsAt`을 뺀 값이 65초이고 `timing.endTick`이 5400이면, 공용 함수 `simulationTickAtViewingTime(65, 5400)`으로 4500틱부터 재생한다. 메시지 사이에는 수신 후 경과 시간을 더한다. 접수 가능 표시는 다음 메시지가 늦어져도 `bettingEndsAt`에 닫는다.

### 장애와 재연결

첫 조회가 실패하면 두 경로 모두 HTTP 503과 `Retry-After: 1`, `{"code":"RACE_UNAVAILABLE","retryable":true}`를 반환한다. 중계 중 실패하면 같은 내용을 `unavailable` 이벤트로 보내고 연결을 닫는다. 연결을 잃으면 접수 가능 표시를 끄고 새 스냅샷을 기다린다. 다음 예시는 초기 503으로 브라우저가 자동 재연결을 중단한 경우에도 1초 뒤 다시 시도한다.

```js
function watchRace(onState) {
  let source;
  let retry;
  function connect() {
    source = new EventSource("/api/races/events");
    source.addEventListener("race", (event) => onState(JSON.parse(event.data)));
    function reconnect() {
      source.close();
      onState(null);
      retry = setTimeout(connect, 1000);
    }
    source.addEventListener("unavailable", reconnect);
    source.onerror = reconnect;
  }
  connect();
  return () => {
    clearTimeout(retry);
    source.close();
  };
}

const stop = watchRace((state) => console.log(state?.status ?? "연결 대기"));
window.addEventListener("pagehide", stop, { once: true });
```

서버는 구독자가 있을 때 200ms마다 한 번씩 조회를 공유한다. 지연으로 마감 등 경계를 지났을 수 있으면 다시 읽고, 계속 지연되면 오류를 알린다. 상태가 그대로면 15초마다 SSE 주석으로 연결을 유지한다. 프록시에서도 응답 캐시와 버퍼링을 끈다. 느린 연결에 변경을 계속 쌓지 않고 종료하며 마지막 구독이 끝나면 주기 조회를 멈춘다.
