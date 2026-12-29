# ECS goals and checkpoint comparison / ECS 목표와 체크포인트 비교

The shared playground shows a goal and its current result for all eight scenes:
active rotation, ball reflection, boid energy, traffic crossing, factory recovery,
particle expiry, Life recurrence and pedestrian arrival. Results describe the
current frame; they do not retain a success history. Reset restarts the goal.
Restore also restores the goal's starting frame reference.

공장은 처음 6틱에 매번 병목 변경을 누르고 마지막 2틱은 한 틱 실행으로 진행합니다.
8틱째 생산 증가량 8 보존과 소비 재개를 확인합니다. 4슬롯 기준 재고 5,
운송 1, 소비 2입니다. 계속 막으면 소비 0으로 실패합니다.

Factory metrics / 공장 지표:

Factory controls / 공장 조작 범위: initial load sets the number of entity slots,
including the producer and consumer; it is not a robot count. Robot placement,
priority, routing and production speed are not configurable. Playback changes
wall-clock pacing only. The bottleneck action blocks consumption for that tick;
repeat it for each of the first six ticks. There are no timed orders.

초기 부하는 생산자·소비자를 포함한 엔티티 슬롯 수이며 로봇 수가 아닙니다.
로봇 배치·우선순위·경로·생산 속도 설정과 제한 시간 주문은 지원하지 않습니다.
재생 속도는 실제 시간의 틱 간격만 바꿉니다. 병목 조작은 해당 한 틱의 소비만
차단하므로 앞 6틱에는 매번 눌러야 합니다.

- Throughput / 처리량: consumption increase since goal start divided by elapsed ticks.
- Waiting / 대기: active cargo slots with x ≥ 9, not cumulative waiting time.
- Idle / 유휴: inactive cargo slots.
- Unprocessed / 미처리: producer stock plus cargo quantities, not outstanding orders.

Save a checkpoint, then select **Compare four strategies for 5 ticks**.
The comparison uses the saved scene, load, state mode, rules and system order.
It advances five fixed inputs under plain, array, batch and ecs and compares
every tick against plain. Agreement is a consistency check; independent scene
expectations in tests establish rule correctness. Controls are disabled while
comparing. The live playground and checkpoint do not advance.

체크포인트 저장 후 **5틱 네 전략 비교**를 실행합니다. 매 틱 상태를 비교해
최초 차이의 전략·틱·ID·필드·기대값·실제값을 표시합니다. 완료시간은 5틱 평균이고
행·열 기록은 마지막 틱 관측입니다. plain의 기록은 미지원이며 0이 아닙니다.
행 교체와 열 기록은 단위가 달라 같은 기록 수를 요구하지 않습니다.

Comparison retains current world frames, the first difference and scalar timing
summaries only. It does not clone checkpoint rows or cache frame histories.
Task observations reuse the existing rendering traversal. All comparison worlds
are disposed in `finally`; results after replacement or unmount are discarded.
The separate `ecs-verification` example remains a 72-tick R0/R1 comparison.

Narrow verification from `examples/`:

```sh
node ../scripts/run-vitest.mjs run ecs/compare.test.ts ecs/world.test.ts ecs/ecs-strategy.test.ts ko/ecs/index.test.tsx en/ecs/index.test.tsx
```
