# ECS 검증 부하

[English](./README.md)

대전략 게임의 모델 계산과 같은 형태의 부하입니다. 프로빈스·주·국가·사단·장비 재고가 있고, 매 Tick 또는 24 Tick마다 도는 System이 있으며, 사단과 국가가 계속 생기고 사라지고, 세계 전체를 저장합니다. Behavon이 이런 모델을 어느 규모까지 감당하는지 재려고 만든 것입니다. [examples/ecs](../ecs/)의 여덟 장면과는 별개이며 코드를 공유하지 않습니다.

## 구성

| 파일 | 내용 |
| --- | --- |
| [world.ts](./world.ts) | 데이터 배치, 지도 생성, 일곱 System. Behavon을 쓰지 않습니다. |
| [r0.ts](./r0.ts) | R0, 기준 구현. 일반 TypedArray 열에서 System을 그대로 실행합니다. |
| [r1.ts](./r1.ts) | R1. 같은 System을 Behavon 공개 API 위에 올린 구현이며, 저장소를 두는 방식이 세 가지입니다(`array`, `label`, `row`). |
| [checks.ts](./checks.ts) | 정답 조건(보존, 관계, 집합, 풀)과 상태 요약값. |
| [save.ts](./save.ts) | 전체 저장, 복원, 바뀐 인덱스만 담는 증분 저장. |
| `*.test.ts` | 정답 검사. R0, 매 Tick R0와 대조한 R1, 저장소 사이의 원자성, 스케줄링과 저장, 변경 기록의 의미. |
| [measure.test.ts](./measure.test.ts), [components.test.ts](./components.test.ts) | 측정. `ECS_VERIFY`를 지정했을 때만 실행됩니다. |
| [run.mjs](./run.mjs), [rounds.mjs](./rounds.mjs) | 측정 한 건을 프로세스 하나로 실행하고 로그를 남깁니다. |
| [build-candidates.mjs](./build-candidates.mjs), [candidate.vitest.config.mjs](./candidate.vitest.config.mjs) | 변경 기록 표현을 바꾼 실험 빌드와, 그 빌드를 불러오는 설정. |

## R1의 구조

`setAt`에 넘긴 값은 다음 평가 전까지 읽을 수 없는데, 한 Tick 안의 뒤쪽 System은 앞쪽 System의 결과에 의존합니다. 그래서 Tick 처리기는 모든 System을 작업 사본에서 실행하고, 전부 성공한 뒤에 바뀐 인덱스만 저장소에 씁니다. 소비자는 Model이 발행한 것만 읽습니다. 확정된 평가 한 번에 프레임 하나가 발행됩니다.

## 정답 검사 실행

```sh
cd examples
node ../scripts/run-vitest.mjs run ecs-verification
```

## 측정 실행

측정은 패키지의 운영 빌드를 쓰고, 구성 하나마다 프로세스 하나를 띄웁니다. 다른 작업이 없는 기기에서 실행합니다. 로그는 `test-results/ecs/<회차>/`에 남습니다.

```sh
cd examples
node ecs-verification/run.mjs point  --round try --impl r0 --divisions 10000 --active 20
node ecs-verification/run.mjs point  --round try --impl r1 --held boxes --divisions 10000 --active 20
node ecs-verification/run.mjs search --round try --impl r1 --strategy label --active 20
node ecs-verification/run.mjs long   --round try --impl r1 --divisions 10000 --ticks 113965
```

`--active`는 이동하고 전투하는 사단의 비율이며 20분의 몇으로 적습니다(1, 10, 20). 실험 빌드를 재려면 저장소 루트에서 `node examples/ecs-verification/build-candidates.mjs`를 한 번 실행한 뒤 `--variant bitset`(또는 `lazy`, `range`, `double`)을 붙입니다. 받는 옵션은 `--round`, `--variant`, `--impl`, `--divisions`, `--active`, `--provinceDivisor`, `--countries`, `--equipment`, `--battalions`, `--support`, `--seed`, `--warmup`, `--ticks`, `--window`, `--strategy`, `--flush`, `--autoDivisor`, `--journal`, `--held`, `--save`, `--repeats`(`queries`의 질의 반복 횟수)이고 `--이름 값` 또는 `--이름=값`으로 씁니다. 모르는 옵션, `--`가 없거나 대소문자가 다른 키, 값이 빠진 옵션, 두 번 준 옵션은 측정 전에 종료 코드 1로 끝납니다. 값이 정해진 옵션은 `--impl` `r0`·`r1`, `--strategy` `array`·`label`·`row`, `--flush` `index`·`root`·`auto`, `--held` `flat`·`rows`·`boxes`, `--journal`·`--save` `1`·`0`만 받고, 다른 값도 같은 방식으로 끝납니다.

`search`는 사단 수 10,000에서 탐색을 시작하며 `--divisions`를 받지 않습니다.
