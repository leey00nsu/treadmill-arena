# 기본 레이서 카탈로그

기본 레이서는 제작자 없이 `READY`로 등록된다. 영문 slug가 DB의 ID와 배포 파일명에 쓰인다. 카탈로그의 GLB는 `/racers/base/<slug>.glb`, PNG 썸네일은 `/racers/base/<slug>.png`에서 제공한다. 이전 `/props/base/<slug>.glb`와 `/props/base/<slug>.png` 요청도 같은 파일로 연결한다. 도감의 공개 경로는 `/racers`로 설계한다.

| 아키타입 | 레이서 (ID) |
| --- | --- |
| 원통형 (`CYLINDER`) | 콜라 캔 (`cola-can`), 청테이프 (`blue-duct-tape`), 컵라면 (`instant-noodle-cup`) |
| 구형·타원형 (`ROUND`) | 수박 (`watermelon`), 테니스공 (`tennis-ball`), 달걀 (`egg`) |
| 박스·납작형 (`BOX`) | 벽돌 (`brick`), 우유팩 (`milk-carton`), 스마트폰 (`smartphone`) |
| 비정형 (`IRREGULAR`) | 바나나 (`banana`), 러버덕 (`rubber-duck`), 미니카 (`toy-car`) |

콜라이더는 버전 1과 평탄화한 XYZ 좌표 배열을 가진 JSON이다. GLB와 콜라이더는 같은 로컬 원점과 Y-up 미터 좌표를 쓰며 GLB의 가장 긴 축은 0.75m다. 물리 스탯은 질량(kg), 마찰·탄성 계수, 구름성·안정성 점수(각 0~100)로 저장한다. 초기 성향 태그와 스탯은 [기본 명단](../../src/entities/racer/base-racers.ts)에 정의한다.

PostgreSQL은 콜라이더 JSON의 형식과 좌표 배열 구조를 검사한다. 시드와 서버 조회는 같은 검증을 사용해 좌표가 유한하고 부피가 있는 3차원 형상을 구성하는지 확인한다. 저장된 콜라이더가 평면이거나 유효하지 않으면 카탈로그 조회가 해당 레이서 ID와 함께 오류를 반환한다.

## 서버 조회와 전적

서버에서 기존 DB 연결의 `db`를 [`getBaseRacerCatalog(db)`](../../src/entities/racer/catalog.server.ts)에 전달한다. 조회는 제작자가 없고 상태가 `READY`인 행을 ID 오름차순으로 반환한다. 각 항목에는 ID, 이름, 아키타입, GLB·썸네일 URL, 콜라이더, 물리 스탯, 태그, 우선 출전 여부와 `career`가 포함된다. 조회에는 DB에 저장된 값이 반영되며, 연결의 수명은 호출자가 관리한다.

`career`는 통산 출전 수(`totalRaces`), 우승 수(`totalWins`), 승률(`winRate`)과 최근 경기(`recentRaces`)를 담는다. 신규 레이서의 값은 각각 `0`, `0`, `null`, `[]`이고 우선 출전은 `false`다. 출전한 레이서의 승률은 저장된 우승 수를 출전 수로 나눈 0~1 비율이다. 경기를 완료할 때 모든 출전자에게 1전, 1위에만 1승을 더한다. 순위와 전적은 같은 트랜잭션에서 한 번만 확정한다. 준비 중이거나 취소된 경기는 전적에 포함하지 않는다.

카탈로그는 통산 카운터와 레이서별 최근 완료 경기 최대 5건을 한 번에 조회한다. [`projectRacerCareer`](../../src/entities/racer/career.ts)가 `FINISHED` 결과의 종료 시각을 내림차순으로 정렬하고, 같은 시각이면 경기 ID 오름차순으로 최대 5개를 고른다. 각 결과에는 경기 ID, UTC ISO 8601 종료 시각, 최종 순위가 포함된다. 통산 카운터와 승률은 최근 결과 목록의 길이와 관계없이 저장된 카운터로 계산한다. `pnpm test:racers`는 체크아웃의 배포 에셋, Rapier 콜라이더와 이 전적 변환을 검사한다.

기존 검사 명령 `pnpm test:props`도 `pnpm test:racers`를 실행한다.

## 공개 도감 데이터와 정렬

서버의 [`getRacerGallery(db)`](../../src/entities/racer/gallery.server.ts)는 기본 카탈로그를 한 번 조회해 ID, 한글 이름, 썸네일·GLB URL, 다섯 스탯, 성향 태그, 공개 차수(`releaseBatch`)와 전적(`career`)만 반환한다. URL은 기존 경로와 외부 주소를 포함해 DB 값을 유지한다. 공개 전적에는 통산 출전 수, 우승 수, 승률과 최신 확정 순위 배열(`recentRanks`, 최대 5건)만 담는다. 콜라이더, 우선 출전 여부, 경기 ID와 종료 시각은 전송하지 않는다.

기본 12종은 모두 1차다. 정식 레이서를 추가할 때는 서버의 `racerReleaseBatches`에 시드 ID와 공개 차수를 함께 등록한다. 동시에 공개하는 레이서에는 같은 차수를 부여한다. 목록에 등록되지 않은 기본 `READY` 레이서도 도감에 포함하며 차수는 0으로 처리한다. 출전이나 재시드로 공개 차수가 바뀌지 않는다.

[`sortGalleryRacers`](../../src/entities/racer/gallery.ts)는 원본을 유지하고 정렬한 새 배열을 반환한다.

- 승률순(`winRate`, 기본값)은 반올림 전 통산 승률이 높은 순이다. 미출전(`null`)은 출전 후 무승(0%)보다 뒤에 둔다.
- 우승순(`wins`)은 통산 우승 수가 많은 순이다.
- 최신순(`latest`)은 공개 차수가 높은 순이다.

세 정렬 모두 기준값이 같으면 가나다순으로, 이름도 같으면 ID 오름차순으로 정렬한다.

## DB 초기 등록

의존성을 설치한 프로젝트 체크아웃에서 대상 PostgreSQL의 `DATABASE_URL`을 셸 환경이나 로컬 환경 파일에 설정하고 다음 순서로 실행한다.

```sh
pnpm db:migrate
pnpm db:seed:racers
```

기존 DB를 갱신할 때는 [실행 중단 및 전환 절차](./race-lifecycle-overview.md#기존-경기-데이터-전환)를 먼저 확인한다. 이전 명령 `pnpm db:seed:props`도 `pnpm db:seed:racers`를 실행한다.

시드는 12종의 초기 데이터와 체크아웃에 포함된 배포 파일을 검사하고 한 트랜잭션에서 빠진 레이서를 등록한다. 기존 ID에 제작자 없는 `READY` 레이서가 있고 정규화 이름이 일치하면 기존 행의 스탯과 전적을 그대로 둔다. 이름 정규화는 Unicode NFKC 변환, 앞뒤 공백 제거, 연속 공백을 한 칸으로 축소, 소문자 변환 순으로 적용한다.

다른 ID가 같은 정규화 이름을 쓰거나 같은 ID가 다른 레이서를 가리키면 시드 전체가 실패한다. 오류에 표시된 충돌이나 누락 파일을 해결한 뒤 같은 명령을 재실행한다. 운영 중 조정한 값은 DB가 보유하므로 초기 명단을 수정한 후 시드를 실행해도 기존 행에는 반영되지 않는다.

## 배포 에셋 재생성

런타임과 DB 시드는 체크아웃에 포함된 에셋을 사용한다. 에셋을 다시 만들 때는 Blender 5.4.0 Alpha 빌드 `745ab9a3e3c5`, macOS의 `sips`, 승인된 번호 접두사 GLB·PNG 원본이 들어 있는 폴더가 필요하다. 프로젝트 루트에서 원본 폴더 경로를 인자로 전달한다.

```sh
blender -b -t 1 --factory-startup --python-exit-code 1 \
  --python scripts/prepare-base-racers.py -- "/원본/모델과썸네일"
```

스크립트는 `public/racers/base/`의 GLB·PNG와 `src/entities/racer/base-colliders.json`을 갱신한다. 배포본을 반영하기 전에 각 모델과 썸네일을 열어 원본을 식별할 수 있는지 확인하고, 모델과 콜라이더의 축·원점·크기를 대조한다.
