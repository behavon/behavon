# WebGPU verification / WebGPU 검증

Run `node scripts/verify-browser-gpu.mjs` with Node 24, Edge, a hardware GPU and locally installed Playwright. An explicit absolute `PLAYWRIGHT_MODULE` path can select a separately provisioned Playwright installation. `GPU_BROWSER_CHANNEL` optionally selects another installed Chromium channel.

Add `--negative-controls` (as the workflow does) to submit in-memory shader variants omitting or duplicating indices at/after 128 and require the result validator to reject both. The Node lifecycle suite also executes an in-memory source variant without mapping cleanup and confirms the unmap assertion detects it. Neither control changes source files on disk.

The manually dispatched [hardware workflow](../.github/workflows/webgpu-device.yml) requires an operator-provisioned self-hosted runner labelled `Windows` and `webgpu`; it installs the browser driver under the runner temporary directory. The public source probe runs before the library build. The workflow then builds the library and installs example dependencies for the dashboard probe. Vite serves current sources, not a distribution bundle. Logs include browser version, source entry points, adapter information, queue submissions, readback totals and the public aggregate backend. No result dataset is saved by the probe.

Required checks: lengths 1/63/64/65/256 at 0.5, `[-2, 5, 1] = 4`, sparse lengths 129/193/256 with only existing indices 128=17, 192=-3, 255=2 yielding **17/14/16**, cancellation `[1e20, 1, -1e20] = 1`, and a forced public WebGPU aggregate over 65537 half-values yielding **32768.5** with exactly two submissions, uploads and maps (263168 uploaded bytes). Missing API/adapter, identifiable software adapters, fallback, fewer than 12 submissions and wrong results fail. Adapter identification is evidence, not hardware attestation. A manually dispatched workflow does not run on every pull request.

`node scripts/run-vitest.mjs run tests/core/dimension-gpu.test.ts tests/core/dimension.test.ts` checks lifecycle behavior with a fake device. Mapping entry is signalled before disposal; completion is released afterward. Both liveness callback and actual Model disposal must reject, unmap once, destroy each of three buffers once and destroy the device once. These tests do not execute WGSL; the hardware probe does. `node --test scripts/verify-browser-gpu.test.mjs` checks rejection of missing submissions, fallback and omitted/duplicated late-lane totals.

한국어: 실장치 자동화는 기본 Node CI와 별도의 수동 실행 workflow입니다. GPU·Edge가 준비된 지정 러너가 필요하며 미지원·소프트웨어 어댑터·fallback을 통과로 처리하지 않습니다. 현재 소스의 실제 제출과 읽기 결과를 검사하고, 긴 비균일 입력의 독립 기대값은 17/14/16입니다. Node fixture는 mapping 진입 후 실제 Model 폐기와 지연 완료·unmap·정리 횟수를 검사합니다. Node의 실GPU 테스트 생략은 실장치 통과 근거가 아닙니다.

The device fixture rounds each lane addition and tree step to f32. Its cancellation check `[1e20, 1, -1e20] = 1` distinguishes the shader's lane tree from a sequential JavaScript sum (0). The hardware probe checks the same input as its tenth direct sum, requiring at least 12 submissions including the two-batch public aggregate. This fixture models arithmetic for routing tests; only the hardware probe executes WGSL.

한국어: fixture는 lane별 덧셈과 트리 단계마다 f32로 반올림합니다. `[1e20, 1, -1e20]`의 기대값 1은 JS 순차 합계 0과 구별됩니다. 같은 입력을 실장치에서도 검사하며 공개 집계의 두 배치를 포함해 최소 12회 제출이 필요합니다. fixture 통과만으로 WGSL 실행을 검증하지는 않습니다.

Neither path establishes physical VRAM reclamation, all-device compatibility or distribution-bundle correctness. Workflow execution requires the runner to be registered and online; repository changes alone do not provision it.

FEAT-081 batches up to 256 independent 256-value workgroups (65536 rows) in one submit/map. Each workgroup keeps the previous lane additions and reduction tree; JavaScript folds returned partials in original chunk order with f32 rounding. A partial final chunk is zero padded on every upload, including after buffer reuse. A session retains one 256 KiB CPU staging array and three GPU buffers totalling 258 KiB; readback copies at most 1 KiB. This scratch budget is below 16 MiB and excludes the existing aggregate input snapshot. Device buffer/binding/workgroup limits are checked before buffer allocation. Buffers are reused across batches and groups, then destroyed on session close; queries do not share sessions.

한국어: 256행 청크 최대 256개를 한 번에 제출하고 읽습니다. 청크 내부 lane 트리와 청크 간 순차 f32 누적 순서를 유지합니다. staging과 GPU 버퍼 3개는 배치·그룹 사이에 재사용하고 세션 종료 시 해제합니다. 마지막 청크의 padding은 재사용할 때도 초기화합니다. 기존 집계 입력 캡처는 위 작업 버퍼 예산에 포함되지 않습니다.

Manual source verification on 2026-12-29: Edge **159.0.4402.78**, Intel **gen-12lp**. The forced public 65537-row aggregate returned **32768.5**, with **2 submits / 2 uploads / 2 maps**, **263168 upload bytes**, and **222.4 ms** including input capture, device/pipeline setup and readback. The previous 256-row submission schedule requires 257 submits for this input (calculated, not a timed baseline). Both omitted/duplicated late-lane negative controls were detected. This single observation is not a general speedup benchmark. Initial attempts timed out while loading source modules; the completed run executed current source and reported no browser errors. The runner now races source import and execution together against its timeout and logs the loading/running boundary.

Narrow verification: `node scripts/run-vitest.mjs run tests/core/dimension-gpu.test.ts tests/core/dimension.test.ts tests/core/dimension-wasm.test.ts` passed **111 tests**, with **1 real-GPU Node test skipped**; the browser run above supplies actual WGSL evidence. `node --test scripts/verify-browser-gpu.test.mjs` passed **1 test**. Tests cover the 65536/65537 boundary, multiple groups, buffer reuse, ordered f32 cancellation, device-limit rejection, second-batch failure/fallback, loss, disposal and late mapping cleanup. Distribution bundles were not rebuilt or verified in this scoped task.

## Mobility benchmark

2026-12-29 · Edge 159.0.4402.78 headless · Intel gen-12lp (non-fallback) · local Vite development server. From the repository root, start the first command in a separate terminal. Install Playwright in the runner environment or set PLAYWRIGHT_MODULE to its absolute ESM entry. The output file must be new.

```powershell
npm --prefix examples run demo:ko -- --host 127.0.0.1 --port 5282 --strictPort
node examples/scripts/verify-mobility.mjs "$env:TEMP/behavon-trips-$(Get-Date -Format yyyyMMddHHmmss).json"
```

Synthetic trips, all zones and hours. Each engine runs 34 scans in rotating order. Exclude the first and three warmups. Nearest-rank p50 / p95 in milliseconds, including transfers, readback and merging, excluding generation, initialization and rendering.

| Rows | JS | WASM SIMD | WebGPU | Prepare click to KPI, five runs (ms) |
|---:|---:|---:|---:|---|
| 100,000 | 1.2 / 2.3 | 1.0 / 1.6 | 7.8 / 9.8 | 75, 171, 67, 69, 75 |
| 1,000,000 | 12.6 / 16.9 | 9.6 / 13.9 | 68.3 / 73.3 | 103, 94, 87, 106, 101 |
| 10,000,000 | 114.6 / 180.0 | 87.4 / 146.8 | 596.5 / 711.6 | 485, 386, 384, 345, 366 |

All 458 integers matched JS for both full scans and a separate morning check. A hand-calculated four-trip case checks each engine independently. The benchmark uses dedicated integer kernels. The public Dimension probe above measures a different f32 workload. At 10M, each GPU scan issued 153 submissions and maps with seven writes per block. Mean host write time was 85.41 ms and encoding through map completion took 525.79 ms. WASM averaged 18.88 ms copying and 72.24 ms in the kernel. These are means across all 34 runs. GPU timestamps were unavailable in this measurement.

100만 행 p95는 세 경로 모두 잠정 100ms 이내였다. 1천만 행에서는 WebGPU가 300ms 목표를 넘었다. 별도 부하 동시 실행에서 1천만 행 p95는 JS 465.1ms, WASM 405.2ms, WebGPU 993.2ms였다. 전원과 부하를 통제한 보장값이 아니다. 최종 비교 중 1천만 행의 rAF 평균은 143.8회/초, 최대 간격은 20.6ms였다. 실제 디스플레이 출력이나 지속적 드래그 응답성을 뜻하지 않는다. 준비는 새 Worker 생성부터 KPI 관찰까지이며 브라우저 기동은 제외한다. 5천만·1억 행은 미측정이다.

## Paired GPU batches

Historical streaming baseline. See [resident inputs](#resident-inputs) for the current default.

The previous table records the original sequential implementation. For a self-contained server, set MOBILITY_SERVE=1 before calling the example script. The same command now exercises two slots of up to 196,608 rows each. Each slot owns six input buffers, a uniform, intermediate sums, output and a mapped result. Together these allocations use less than 11 MB, excluding device and driver overhead. Data still crosses the host boundary once per scan. Source columns are not retained in GPU storage between queries.

For each workgroup, at most 1,024 trips contribute to one partial. Even the largest distance partial fits u32. The second pass tracks carry in the high word, merges minimum and maximum separately and returns 458 pairs. The Worker combines pairs as exact JS integers. A deliberately omitted final trip and a stale response are negative controls. The public f32 path instead packs consecutive groups into 256-chunk submissions and preserves each group's accumulation order.

Intermediate run before splitting individual writes into 65,536-row blocks. Edge 159.0.4402.78 on Intel gen-12lp, local Vite, 2026-12-29. The generator now includes airport departures. Differences across runs also include system load, so the historical comparison cannot isolate the effect of scheduling. Times are p50 / p95 in ms.

| Trips | JS | WASM | WebGPU | GPU submissions and maps per scan |
|---:|---:|---:|---:|---:|
| 100,000 | 2.8 / 3.3 | 1.9 / 2.2 | 5.5 / 7.5 | 1 |
| 1,000,000 | 26.5 / 28.4 | 17.1 / 21.4 | 28.0 / 31.0 | 6 |
| 10,000,000 | 122.0 / 267.8 | 92.4 / 160.3 | 196.8 / 249.7 | 51 |

At 10M the mean host write took 89.57 ms and timestamps reported 11.29 ms across compute passes. The sum of slot mapping waits was 177.97 ms. These intervals overlap and timestamp precision varies. A separate run under load recorded WebGPU p95 of 332.4 ms, above the proposed 300 ms target. Automatic selection stays JS. Neither this single adapter nor these query shapes establish a portable crossover. The public thresholds remain caller controlled.

The variant probe fixes the input at 393,217 rows and three submissions. With one warmup and four samples, nearest-rank p50 dropped from 18.7 to 14.4 ms when overlapping two slots on generated data. Four local counter banks took 13.6 ms, but increased the airport case from 13.2 to 14.0 ms. Keep one bank by default. The no-timestamp control disables device timestamps only. The public probe also checks instrumentation fully off, host only and optional device timing.

한국어 검증 요약 — 1천만 행당 제출과 매핑은 각각 51회다. 두 슬롯의 대기 시간이 겹치므로 합산해 전체 지연으로 해석하지 않는다. GPU 원본을 상주시킬 때의 추가 비용은 이 측정에서 제외했다. 필터를 바꿀 때마다 240 MB를 다시 전송한다. 시간 측정 미지원은 0과 구분한다. 실장치마다 동일한 입력과 실패 대조군을 다시 확인한다.

## Bounded writes before residency

Each submission now combines up to three 65,536-row blocks. A 10M scan uses 918 column writes and 51 parameter writes. These figures exclude setup. A reference row or a matching accelerator row must contain all 34 samples to get a latency verdict. The two provisional limits are 100 ms for 1M and 300 ms for 10M. This run used the managed Vite server, with other local work in progress.

| Rows | JS p50 / p95 ms | WASM p50 / p95 ms | WebGPU p50 / p95 ms |
|---:|---:|---:|---:|
| 100000 | 2.2 / 3.1 | 1.8 / 2.2 | 5.6 / 6.4 |
| 1000000 | 10.8 / 15.5 | 8.4 / 9.9 | 20.1 / 28.4 |
| 10000000 | 254.6 / 320.4 | 174.1 / 208.3 | 289.3 / 317.9 |

This 10M measurement missed the provisional GPU target. One run does not establish a device threshold. All engines matched the four-row oracle and the comparison results. Each run also checks an intentionally omitted tail and a reversed completion order.

The public hardware probe checks 257 groups, two submissions, 263,168 bytes uploaded, disposal during mapping and all four omitted or duplicated lane controls. Timestamp readback adds two maps for these two submissions. On this adapter the short passes returned 0 ms at timestamp precision. Missing measurements use null.

다른 테스트 종료 뒤 같은 브라우저와 코드로 1천만 행을 재측정했다. 중앙값 / p95(ms)는 JS 106.8 / 154.7, WASM 82.1 / 91.7, WebGPU 180.2 / 204.8이다. 세 경로 모두 이 실행에서 잠정 목표를 달성했다. 동시 부하에서 WebGPU는 317.9 ms로 초과했고, 두 실행 모두 WASM의 중앙값이 가장 낮았다.

## Resident inputs

For the same command on Edge 159.0.4402.78 and Intel gen-12lp, WebGPU now uploads the six immutable Worker columns once per dataset and device through 10 million trips. Every write still covers at most 65,536 rows. The device keeps at most 240 MB of input plus 10,155,488 bytes of explicit working buffers. Device overhead and driver allocations are separate. Larger stages, insufficient binding limits and rejected allocations use the bounded streaming path. A replaced dataset, a backend change, a comparison or a lost device invalidates the previous session. Failure of a forced backend remains visible.

| Trips | Input MB | GPU first scan ms | JS p50 / p95 ms | WASM p50 / p95 ms | WebGPU p50 / p95 ms |
|---:|---:|---:|---:|---:|---:|
| 100,000 | 2.4 | 19.8 | 1.0 / 1.5 | 0.8 / 1.0 | 3.2 / 4.9 |
| 1,000,000 | 24 | 50.6 | 10.4 / 16.4 | 8.6 / 12.1 | 10.3 / 12.2 |
| 10,000,000 | 240 | 226.0 | 117.8 / 136.7 | 80.5 / 91.2 | 86.4 / 91.6 |

First scan includes the upload and excludes engine initialization. All 458 values matched. At 10M the comparison transferred 240 MB across 34 scans, down from 8,160 MB. Each scan still submits 51 times and maps 51 results. The separate dashboard session uploaded 240 MB for the morning query and 0 MB after resetting the filter. Auto stays JS. Keep the first and repeated timings separate when deciding whether the upload is worthwhile.

실장치 측정은 1천만 행까지 진행했다. 5천만·1억 행은 입력 크기 분기만 검사했다. 실행 화면의 GPU 값은 보관 중인 원본 용량이고 ↑는 현재 질의에서 쓴 원본 용량이다. 비교 화면의 입력 바이트는 모든 반복의 누계다. 장치 한도나 메모리 부족으로 상주 할당이 거부되면 고정 버퍼로 나눠 전송한다.

10만·100만·1천만 행에서 구역 1과 5 사이를 각각 4회 드래그했다. 선택 반영과 집계 종료까지 포함한 평균 rAF/s는 130.3·141.4·137.4, 최대 간격은 34.8·20.8·20.9 ms였다. 실제 표시 프레임 수는 측정하지 않았다.

A separate Edge run alternated four drags between zones 1 and 5 at each size. The harness checks the destination and waits for the query to finish. At 10M rows it observed 137.4 animation callbacks per second with a maximum gap of 20.9 ms. This measures callback cadence, not presented frames.

## Browser checks for examples

With the same PLAYWRIGHT_MODULE and Edge setup, run `node examples/scripts/verify-demo-guides.mjs` from the repository root. The script serves both languages locally. It checks each registered hash and restart, then exercises the letter join, observatory, ECS checkpoint and four-strategy comparison. Supply an unused JSON filename to retain the per-example observations.

The mobility harness now separates command encoding from queue submission. The off control disables GPU instrumentation and compares all 458 results while the outer benchmark still measures elapsed time. The no-timestamp control keeps host counters. The mixed-filter control runs different tail lengths on both slots concurrently. The final checks inject a module Worker failure, retry with 100,000 rows and simulate low device memory without allocating the largest dataset.

한영 예제의 해시 진입과 재시작은 저장소 루트에서 `node examples/scripts/verify-demo-guides.mjs`로 검사한다. 이동 분석 검사는 명령 인코딩과 제출을 분리하고, 계측을 끈 대조군과 타임스탬프만 끈 대조군을 구분한다. 입력 길이와 필터가 다른 두 슬롯의 결과를 확인하고 Worker 오류 뒤 재시도와 메모리 부족 안내도 확인한다. 결과 수신 후 두 번째 프레임까지의 시간은 실제 화면 표시 지연을 보장하지 않는다.
