# 서버 경주 워커와 리플레이

서버는 출전자와 트랙을 확정한 뒤 한 경주를 한 번의 `runRace` 호출로 계산한다. 워커는 Rapier로 순위와 탈락을 판정하고, 위치·회전과 계기판 값을 리플레이로 압축한다. 호출자는 [경주 사이클](./treadmill-arena-prd.md#31-자동-경주-사이클-prd-race-cycle)에 맞춰 결과 저장, 파일 배포와 방송 시각 결정을 담당한다.

## 빌드와 호출

Node.js 22.13 이상 22.x와 pnpm 10을 사용한다. 프로젝트 루트에서 `pnpm install --frozen-lockfile` 후 `pnpm build`를 실행하면 워커와 Next 앱을 함께 빌드한다. 워커만 컴파일하려면 `pnpm build:race`, 물리·재생·워커 회귀 검사는 `pnpm test:race`를 실행한다.

배포할 때 `out/race/`의 디렉터리 구조를 유지하고 운영 의존성 `@dimforge/rapier3d-compat` 0.21.0을 설치한다. 일반 Node에서 CommonJS 서버 모듈이 자신의 위치를 기준으로 `worker.js`를 찾는다. 실행 시 TypeScript 로더, DB, 모델 파일이나 CDN 연결은 필요 없다.

다음 명령은 프로젝트 루트에서 기본 카탈로그를 입력 JSON으로 준비한다. 이 준비 단계만 개발용 `tsx`를 사용한다.

```sh
pnpm exec tsx -e '
  import { getBaseRacerSeedRows } from "./src/entities/racer/base-racers.ts"
  const entrants = getBaseRacerSeedRows().slice(0, 8)
  console.log(JSON.stringify({ entrants, seed: 42, track: "STANDARD" }))
' > /tmp/arena-input.json
```

아래 예제는 경주를 실행하고 JSON과 Gzip의 종료 틱 및 출전자 순서를 대조한다.

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { runRace } from "./out/race/features/race-simulation/server.js"
import { decodeReplayGzip } from "./out/race/shared/replay/decode-replay.js"

const input = JSON.parse(await readFile("/tmp/arena-input.json", "utf8"))
const { result, replayGzip, timings } = await runRace(input)
const replay = await decodeReplayGzip(replayGzip)
assert.equal(replay.endTick, result.endTick)
assert.deepEqual(replay.racerIds, result.racerIds)
console.log(result.rankings, result.eliminations, replayGzip.byteLength, timings)
JS
```

## 서버 입출력과 실패 처리

- `RaceInput`은 `entrants` 8~10개, `track`, 부호 없는 32비트 정수 `seed`로 구성한다. 트랙 이름은 `STANDARD`, `STEEP_INCLINE`, `HIGH_SPEED`, `BRAWL`, `SLIPPERY` 중 하나다. 직접 계산은 기본적으로 현재 프리셋을 쓴다. 저장된 경기에는 편성 당시의 `trackConfig`를 함께 넘긴다. 워커는 이름·버전과 모든 설정 필드가 등록된 프리셋과 일치하는지 검사한다.
- 각 출전자는 중복 없는 `id`(UTF-8 최대 255바이트), 카탈로그의 `colliderData`, `mass`, `friction`, `restitution`을 제공한다. `start`를 생략하면 입력 순서와 트랙 폭에 따라 배치하고 시드에서 구한 초기 속도와 각속도로 비스듬히 굴려 보낸다. 직접 지정할 때는 세계 좌표의 `position`(x, y, z, 단위 m, Y축 위쪽)과 선택적 단위 쿼터니언 `rotation`(x, y, z, w)을 사용한다. 직접 지정한 레이서는 정지 상태에서 출발하며 회전을 생략하면 초기 트랙 경사에 맞춘다.
- `runRace(input, timeoutMs)`는 입력을 구조화 복사해 새 워커에 넘긴다. 제한 시간 기본값은 10,000ms다. 응답, 오류, 응답 전 종료, 시간 초과 중 첫 결과로 판정하고 타이머 해제와 워커 종료 후 호출을 마친다. 잘못된 입력이나 인코딩 실패 등으로 Promise가 거부되면 부분 결과를 사용하지 않는다. 다음 호출은 독립적으로 실행된다.
- `result`는 JSON으로 전달할 유효 설정 `track`, 출전자 순서 `racerIds`, 전체 순위 `rankings`, 탈락 기록 `eliminations`, 낙하 자세 `falls`와 타이밍 정보다. `rankings[0]`은 워커의 내부 판정 순서에서 첫 번째 레이서다. 생존자의 `eliminatedAtTick`은 `null`이다. 탈락 이벤트는 `racerId`, 물리 시각 `tick`, 마지막 유효 진행축 위치 `lastValidProgressMeters`를 담는다. 순위는 양자화 전의 위치로 결정한다.
- `replayGzip`은 유효 바이트만 담은 `Uint8Array`다. 본 경주 프레임은 이 파일에만 들어간다. 낙하 배열은 결과 JSON에 포함하므로 용량을 따로 산정한다. `timings`에는 워커 내부 WASM 초기화, 낙하를 포함한 물리 계산, 인코딩·압축 시간이 각각 `initializationMs`, `physicsMs`, `encodingMs`로 들어간다. 모듈 로드와 스레드 생성·종료까지 포함한 지연은 호출자가 `await runRace(...)` 전후에 측정한다.

[공식 결과](./race-lifecycle-overview.md#전원-탈락-판정-전환)는 편성에 저장된 규칙으로 확정한다. 물리는 매 틱 모든 탈락을 반영한 다음 생존자가 한 종 이하면 멈춘다. 마지막 생존자들이 같은 틱에 모두 탈락한 신규 경기는 정규·연장·상한 틱 모두 무효다. 이 경우에도 워커는 검증용 전체 순서와 모든 낙하 자세를 반환한다. 우승자와 공식 순위는 없다. 한 종 생존, 상한에서 복수 생존 또는 종전 규칙의 경기는 내부 순서를 공식 순위로 사용한다. 공개 파일에는 판정 사유·순위·환불 정보를 싣지 않는다.

## 트랙과 탈락 판정

신형 신규 편성은 아래의 버전 3 설정을 사용한다. 벨트 길이는 9m다. 각 트랙은 출발할 때의 경사와 폭, 마찰을 경기 내내 유지한다. 벨트는 첫 20초 동안 아래 표의 20초 속도까지 선형으로 가속한다. 이후 정규 60초까지는 초당 0.1m/s씩, 두 종 이상 남아 연장으로 넘어가면 그 시점의 속도에서 초당 0.4m/s씩 빨라진다. 최고 속도 62m/s는 HUD의 부호 없는 16비트 한도 65.535m/s 이내다.

| 트랙 | 폭(m) | 출발 → 20초 → 60초 → 90초 → 180초 속도(m/s) | 고정 경사 | 벨트 마찰 |
| --- | ---: | ---: | ---: | ---: |
| `STANDARD` | 5 | 1 → 7 → 11 → 23 → 59 | 1° | 0.84 |
| `STEEP_INCLINE` | 5 | 1 → 7 → 11 → 23 → 59 | 3° | 0.84 |
| `HIGH_SPEED` | 5 | 2 → 10 → 14 → 26 → 62 | 2° | 0.84 |
| `BRAWL` | 2.6 | 1 → 7 → 11 → 23 → 59 | 1° | 0.84 |
| `SLIPPERY` | 5 | 1.25 → 7.5 → 11.5 → 23.5 → 59.5 | 1° | 0.12 |

버전 2는 위 표와 같은 정규 구간을 사용한다. 버전 2와 무버전은 물리 90초까지 기존의 0.1m/s² 가속도와 반동을 유지한다. 버전 2의 90초 속도는 기본·급경사·난투 14m/s, 초고속 17m/s, 미끄럼 14.5m/s다.

초기 편성과 구형 원복 편성의 `trackConfig`에는 `version` 필드가 없다. 이 설정은 기본 폭 5m, 경사 1°, 마찰 0.75, 속도 1 → 7 → 11 → 14m/s를 사용한다. 급경사만 경사 5°, 고속만 속도 1.75 → 9 → 13 → 16m/s, 난투만 폭 2.75m, 미끄럼만 마찰 0.12로 바뀐다. 신형 모델을 사용하던 이전 편성도 이 설정으로 계산한다. 시간 규칙은 편성의 트랙 버전으로 결정하며 모델 주소나 콜라이더 버전으로 추측하지 않는다.

`result.track`은 경주가 일찍 끝나도 트랙의 전체 가속 설정을 반환한다.

- `beltSpeedMetersPerSecond`는 출발 속도다. `accelerationSeconds`는 첫 가속 구간의 길이(20초), `rampEndSpeedMetersPerSecond`는 그 구간이 끝날 때의 속도다.
- `postRampAccelerationMetersPerSecondSquared`는 정규 구간에서 20초 이후의 가속도(0.1m/s²)다. `regulationMaxSpeedMetersPerSecond`는 정규 60초 시점의 속도다.
- `startInclineDegrees`와 `regulationEndInclineDegrees`는 같은 값이다. 연장에서도 이 각도를 유지한다.

프리뷰는 리플레이 프레임에서 속도와 경사를 읽는다. 연속한 두 표본의 평균 속도에 물리 경과 시간을 곱해 벨트 이동 거리를 누적하므로 탐색 방향과 관계없이 같은 시각의 위치를 복원한다. 기본 트랙에서 물리 20초, 40초, 60초의 누적 거리는 각각 80m, 240m, 440m다.

벨트는 윗면과 닿은 레이서의 접촉점에만 힘을 가한다. 레이서와 벨트 중 작은 마찰 계수를 사용해 전달 가능한 충격량을 제한한다. 양옆에는 14cm 높이의 난간이 있고 카메라 쪽 끝에는 11cm 높이의 반동판이 있다. 레이서가 반동판의 앞면을 누를 때마다 진입 속도와 접촉 각도에 따라 한 번 튕긴다. 버전 3은 물리 3,600틱 이후 반동 충격량에 `max(0, (4800 − tick) / 1200)`을 곱한다. 높이는 그대로 두고 표시색을 같은 비율로 어둡게 한다. 4,800틱부터는 반동과 그 충돌 효과를 끈다. 반동판을 넘어가거나 옆으로 튀어 몸체 원점이 벨트 길이 또는 폭을 벗어나면 해당 틱에 탈락한다. 트랙 표면 아래로 0.5m를 초과해 떨어져도 탈락한다.

## 이탈과 바닥 접촉

워커는 탈락한 강체를 경주에서 제거하기 직전에 위치·회전·선속도·각속도를 복사한다. 순위를 확정한 뒤 각 물체를 별도 Rapier 세계에서 60Hz로 계산한다. 같은 충돌 형상·질량과 중력을 사용한다. 둥근 모서리를 구르는 동안에는 접촉으로 회전할 수 있다. 벨트 구동과 반동판의 추진력, 다른 레이서와의 충돌은 없다. 모서리에서 멎거나 안쪽으로 밀리면 지지를 해제하고 직전 상태에서 다시 계산한다. 넘어간 경계마다 안쪽으로 되돌아가는 속도만 제한한다.

- `result.falls`는 탈락 이벤트마다 한 건을 담고 탈락자가 없으면 빈 배열이다. 각 항목은 `racerId`, 탈락 틱 `startTick`, 자세 배열 `samples`로 구성한다. 각 표본은 상대 틱 `tick`, 세계 좌표 `position`(m), 단위 쿼터니언 `rotation`이다.
- 상대 0은 양자화 전 이탈 자세다. 이후 3틱 간격으로 기록하며 세계 y = −3m인 바닥에 처음 닿은 틱을 항상 포함한다. 마지막 틱 안에서 접촉 시점을 좁혀 착지 자세를 구한다. 상대 300틱까지 착지하지 못하거나 비유한 값이 나오면 결과와 압축 파일을 모두 반환하지 않고 호출을 실패 처리한다.
- 프리뷰는 탈락 이벤트와 낙하의 ID·시각이 일대일로 맞는지, 표본 간격·개수·자세가 유효한지 검사한다. 첫 자세는 리플레이에 고정된 이탈 자세와 대조하고 마지막 자세는 회전한 충돌 형상의 최저점이 바닥에 닿는지 확인한다. 검사를 통과하지 못하면 재생을 차단하고 **다시 시도**로 같은 경주를 다시 계산할 수 있다.

## 관전 시간과 재생

브라우저는 `src/shared/replay/`의 디코더와 시간 변환 함수를 사용한다. 서버 시각과 시작 시각의 차이를 **초**로 바꿔 넘기면 중간 입장 시에도 같은 틱의 프레임과 탈락 기록을 조회할 수 있다.

```ts
import { decodeReplayGzip } from "@/shared/replay/decode-replay"
import { replayAtViewingTime } from "@/shared/replay/playback"

const replay = await decodeReplayGzip(replayGzip)
const elapsedSeconds = (Date.now() + serverTimeOffset - raceStartsAt) / 1000
const { tick, frame, eliminations } = replayAtViewingTime(replay, result.eliminations, elapsedSeconds)
```

- Gzip 파일을 그대로 받으면 `decodeReplayGzip`을 쓴다. 압축 해제 과정에서 Gzip CRC와 길이를 확인하며, 출력 크기를 최대 521,120바이트(10종, ID당 255바이트, 3,601프레임)로 제한한다. 압축 해제나 검사가 실패한 경우 해당 경주 파일을 폐기한다.
- HTTP 클라이언트가 `Content-Encoding: gzip`을 처리해 이미 압축이 풀렸다면 전송 계층에서 무결성 확인과 압축 해제가 성공한 경우에만 `decodeReplay`를 쓴다. 이 함수는 버전, 헤더, 길이, 출전자 ID와 회전값 등 형식을 검사한다. 원시 바이트에는 별도 체크섬이 없다. 형식상 유효한 위치·HUD 값의 변조나 손상은 이 검사만으로 감지할 수 없다. 발행과 관전·프리뷰는 저장된 트랙 설정의 경사·속도 곡선을 각 프레임과 대조해 양자화 허용치를 벗어나면 거부한다. 원시 파일을 별도로 저장하거나 전달할 때는 필요한 무결성 검사를 호출자가 수행한다.
- v1과 v2는 모두 리틀엔디언 16바이트 헤더(`TRPL`, 버전, 출전자 수, 물리 Hz, 표본 간격, 종료 틱, 프레임 수, 연장 시작 틱과 배율), 길이가 붙은 UTF-8 ID 목록, 채널별 차분 데이터 순이다. HUD는 속도(m/s)와 경사(°)를 0.001 단위로 저장한다. 자세는 위치(cm)와 정규화한 회전 성분(배율 32,767)을 `Int16`로 기록한다. `frame.poses[i]`는 `replay.racerIds[i]`에 대응한다.
- 물리는 초당 60틱, 프레임은 0틱부터 3틱 간격이다. 마지막 표본과 종료 틱이 다르면 종료 자세를 추가한다. `frame`은 조회 시점까지의 마지막 표본이며, `tick`은 보간에 쓸 수 있는 소수 틱이다. 탈락은 프레임 간격과 관계없이 해당 틱부터 표시한다.
- `simulationDurationSeconds`는 `endTick / 60`이다. 연장이 없으면 `overtimeStartTick`은 `null`이고, 있으면 3,600이다. 트랙 버전 3은 리플레이 v2와 2배속만 허용한다. 5,400틱은 관전 75초, 상한 10,800틱은 120초다. 무버전과 버전 2는 리플레이 v1과 3배속만 허용해 4,500틱은 관전 65초, 상한 5,400틱은 70초다. 실제 종료 뒤에는 마지막 상태를 유지한다. 관전 종료 시각은 `viewingDurationSeconds`, 개별 이벤트의 관전 시각은 `timing.ts`의 `viewingSecondsAtTick(event.tick, replay.overtimePlaybackRate)`으로 구한다.

### 낙하 자세 조회

게시된 `falls.json`은 [decodeFalls](../../src/shared/replay/falls.ts)에 JSON 객체와 복호화한 리플레이를 전달해 읽는다. 기존 파일의 `propIds`와 `propId`, 새 파일의 `racerIds`와 `racerId`를 지원한다. 두 표기가 함께 있으면 값과 순서가 일치해야 한다. 리플레이와 출전 순서나 종료 틱이 다르거나 같은 레이서가 두 번 낙하하면 재생을 중단한다. 반환값은 `racerIds`와 `racerId`만 사용한다.

```ts
import { decodeFalls } from "@/shared/replay/falls"

const falls = decodeFalls(await fallsResponse.json(), replay)
```

리플레이 프레임은 탈락 이후에도 이탈 자세를 유지한다. 실제 모델은 이탈 직전 표본에서 `samples[0]`까지 보간하고, 이탈 순간부터는 낙하 배열의 두 이웃 자세를 위치 선형 보간과 최단 경로 구면 보간으로 연결한다. 생존 여부와 모델 표시 여부는 별도로 결정한다.

- 경기 중에는 위에서 구한 `tick - startTick`을 낙하 상대 틱으로 쓴다. 연장 배율이 이미 반영된 값이다.
- 종료 후에는 `endTick - startTick + 결과 재생 초 × 60`으로 낙하만 진행한다. 결과 재생 초는 사용자 배속을 반영한 재생 시간이 `viewingDurationSeconds`를 초과한 양이다. 연장 배율은 적용하지 않는다. 상대 틱을 쓰므로 10,800틱에 시작한 낙하도 재생한다. 프리뷰는 착지 자세를 9틱 동안 보여 준 뒤 모델을 숨긴다.

## 개발용 3D 경주 프리뷰

프로젝트 루트에서 `pnpm dev`를 실행하고 [경주 리플레이](http://localhost:3000/dev/race)를 연다. 개발 서버가 시작되기 전에 `pnpm build:race`로 워커를 컴파일한다. 워커 소스를 변경한 경우 개발 서버를 다시 시작한다. DB 연결이나 로그인이 필요 없으며 결과를 저장하지 않는다. 3D 화면에는 WebGL 2가 필요하다.

- 처음에는 기본 트랙, 시드 42, 기본 카탈로그 앞 8종으로 계산해 자동 재생한다. 트랙을 선택하고 **다시 계산**을 누르면 새 워커에서 한 번 실행한다. 난투는 10종이 출전한다. **다시 보기**는 서버 호출 없이 같은 기록을 처음부터 재생한다.
- 재생 속도는 관전 시간 기준으로 0.5배, 1배, 2배를 선택한다. 탐색 막대를 옮기면 멈춘 상태에서 해당 시각을 확인할 수 있다. 재생 버튼 양옆의 화살표로 물리 시간을 한 틱씩 이동한다. 탈락 시각은 관전 초와 물리 틱으로 표시한다. 개발용 프리뷰는 편성·정산과 독립적으로 종료 시 워커의 전체 순서와 내부 1위를 표시하며 되감으면 그 시각까지 확정된 기록만 남는다.
- 종료점으로 탐색하면 종료 순간의 자세로 멈춘다. **재생**을 누르면 남은 낙하가 이어진다. 결과 화면에서도 일시정지와 배속을 사용할 수 있다. 마지막 착지 표시가 끝나면 자동으로 멈춘다. 되감기·다시 보기·다시 계산은 결과 화면의 재생 시간을 초기화한다.
- 기본 트랙에서 **연장 예시**를 선택하고 다시 계산한다. 같은 8종을 시드 13으로 출발시킨다. **연장 시작으로**를 누르면 관전 60초인 3,600틱에서 멈춘다. 이때 속도는 11m/s이고 경사는 1°다. 기본 재생 배속에서 관전 1초에 물리 2초가 지나므로 관전 65초에는 15m/s가 된다.
- 장면을 드래그해 회전하고 휠이나 두 손가락으로 확대·축소한다. **시점 복귀**로 반동판 쪽에서 양쪽 난간과 벨트 전체를 보는 고정 시점으로 돌아간다. **콜라이더**는 모델의 실제 충돌 형상을 연두색 선으로 겹쳐 보여 준다. 계산, 기록 해제 또는 모델 로딩에 실패하면 **다시 시도**로 같은 설정을 새로 실행한다.

개발 환경에서만 동일 출처의 `POST /dev/race/simulate`에 `Content-Type: application/json`과 `{"track":"STANDARD","layout":"default"}`를 보낸다. `track`에는 위의 다섯 트랙 이름을 쓴다. `layout`은 기본 배치인 `default` 또는 기본 트랙 전용인 `overtime`이다. 다른 입력은 받지 않는다. 응답은 결과 `result`, 출전 순서의 로컬 모델과 콜라이더 `models`, 압축 기록 `replayGzipBase64`를 담고 캐시하지 않는다. `pnpm build` 후 `pnpm start`로 실행하면 페이지와 계산 요청 모두 HTTP 404를 반환한다.
