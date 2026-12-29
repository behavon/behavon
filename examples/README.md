# Behavon 예제 · Examples

한국어와 영어로 작성된 62개 공개 API 예제 패키지입니다. 에디터에서 폴더로 바로 읽거나, 브라우저 데모 앱을 띄워 관심 키워드별로 필터링하며 실행해 볼 수 있습니다.

62 bilingual examples built solely on the public `behavon` package API. Browse them in your editor via the theme indexes below, or run the interactive demo app in your browser to filter by domain and theme keywords.

- **한국어 전체 목차 및 키워드별 찾아보기**: [ko/README.md](./ko/README.md)
- **English full index & keyword finder**: [en/README.md](./en/README.md)

## 빠른 실행 · Quick start

```sh
# 1. 저장소 루트에서 behavon 빌드 / Build behavon at the repo root first
npm run build

# 2. examples 설치 및 브라우저 길잡이 데모 실행 / Install and launch the interactive demo
cd examples
npm install
npm run demo:ko   # 한국어 데모 앱 (길잡이 홈 + 14개 키워드 필터)
npm run demo:en   # English demo app (Overview map + 14 keyword chips)
```

데모 앱은 README를 읽지 않고 바로 열어도 **6단계 추천 입문 코스**와 **14개 테마·키워드 필터 칩**(D3 시각화, 게임·시뮬레이션, 대규모 배열, 트랜잭션, 서버, 아키텍처, 상태기계, 논리·언어 구현 등)으로 원하는 예제만 추려 볼 수 있습니다.

## 처음 시작하는 6단계 코스 · 6-step starter path

| 단계 / Step | ID | 한국어 | English | 언제 보는가 / When to read |
| --- | --- | --- | --- | --- |
| 1 | `basic-state` | [기초: 상태 갱신](./ko/basic-state/) | [Basic: State updates](./en/basic-state/) | React 밖의 상태 선언과 일반 값 vs 함수형 누적 차이를 처음 볼 때 |
| 2 | `counter` | [카운터](./ko/counter/) | [Counter](./en/counter/) | Model을 `Port`·`Snapshot`으로 React 화면에 연결하는 최소 흐름 |
| 3 | `todo-list` | [할 일 목록](./ko/todo-list/) | [Todo list](./en/todo-list/) | 도메인 리듀서와 Presenter 분리, 영역별 부분 Snapshot 구독 |
| 4 | `team-board` | [팀 보드](./ko/team-board/) | [Team board](./en/team-board/) | 여러 도메인 Model을 `Signal → Slot`으로 조립하고 비동기 저장 연결 |
| 5 | `search` | [실시간 검색](./ko/search/) | [Live search](./en/search/) | 연속 입력 중 이전 비동기 요청을 자동 취소(`useFuture` `latest`)할 때 |
| 6 | `bank-transfer` | [다중 계좌 이체](./ko/bank-transfer/) | [Bank transfer](./en/bank-transfer/) | 여러 Model의 상태를 한 `transaction`으로 묶어 실패 시 전체 롤백할 때 |

## 디렉터리 구성 · Directory layout

| 경로 / Path | 역할 / Purpose |
| --- | --- |
| [ko/](./ko/) · [en/](./en/) | 62개 예제별 폴더(`ko/<id>/`, `en/<id>/`)와 브라우저 탐색 앱(`ko/demo/`, `en/demo/`). 모든 예제는 동일한 고정 `<id>`를 공유합니다. |
| [catalog.ts](./catalog.ts) | 62개 예제의 공식 한·영 제목, 진입 이유(`whenToRead`), 14개 테마 키워드(`EXAMPLE_TAGS`), 핵심 파일 경로, 공개 API 전수 대응표의 단일 원본. |
| [demo-overview.tsx](./demo-overview.tsx) | 한·영 데모 앱이 공유하는 첫 길잡이(Overview) 화면과 다중 태그 필터링 로직. |
| `d3-originals*`, `selection-*`, [d3-data/](./d3-data/) | `selection-lab`의 D3 학습 갤러리와 별도 `selection-observatory`의 관측 Model·React 뷰를 한·영 데모가 공유합니다. |
| [ecs/](./ecs/) | `ecs` 예제의 한·영 공용 물리·군집 시뮬레이션 월드와 배열 전략. |
| [ecs-verification/](./ecs-verification/) | `ecs-verification` 예제의 한·영 공용 검증 부하(대전략 게임 형태의 월드, R0·R1 구현, 정답 검사, 측정 실행기). |
| [benchmark/](./benchmark/) | `benchmark` 예제의 한·영 공용 측정·통계 모듈. |

## 검증 명령 · Verification

```sh
cd examples
npm test                  # typecheck + README 코드 추출 검사 + ESLint + 카탈로그·한영 대칭·Vite 빌드 + 전체 테스트
npm run docs:examples-index # catalog.ts 기준으로 ko/README.md · en/README.md 색인 갱신
npm run docs:demo-guide   # cases.tsx 기준으로 개별 예제 README의 데모 가이드 블록 갱신
```
