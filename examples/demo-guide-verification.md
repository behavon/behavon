# 예제 안내 검증 / Demo guide verification

DOC-104의 `demo-guide-contract.test.tsx`는 한영 등록을 실제 `createDemoHost`로 열고 아래 15개 과제를 재생한다. 정답은 안내·모델 출력·다른 언어 구현에서 가져오지 않는다. 페아노 과제는 표시한 단계의 버튼명·결과, 실제 화면 결과, 디스크 README의 같은 번호 단계, 관련 링크의 등록 ID와 해시까지 함께 확인한다. 추가 과제는 실제 화면과 표시 안내를 확인하며, 변경된 README는 사용자가 재생성한 뒤 별도 동기화 검사로 확인한다.

`test-utils/guide-observation.ts`는 이 관측을 검사하는 테스트 전용 보조 코드다. 안내와 README를 함께 잘못 바꾸는 버튼명·결과 대조군, 실제 결과만 틀리는 대조군, 존재하지 않는 관련 목적지 대조군을 양쪽 언어에서 실행한다. 파일이나 등록부를 변조하지 않고 현재 테스트의 DOM과 README 문자열만 바꾼다.

Run from `examples/` with both write-mode variables unset:

```powershell
Remove-Item Env:DEMO_GUIDE_WRITE_README -ErrorAction SilentlyContinue
Remove-Item Env:EXAMPLES_INDEX_WRITE -ErrorAction SilentlyContinue
node ../scripts/run-vitest.mjs run demo-guide-contract.test.tsx test-utils/guide-observation.test.ts ko/demo/guide-steps.test.tsx en/demo/guide-steps.test.tsx ko/demo/demo-host.test.tsx en/demo/demo-host.test.tsx ko/demo/main.test.tsx en/demo/main.test.tsx --maxWorkers=2
```

README 생성·색인 동기화는 별도 `ko/demo/readme-guide.test.ts`와 `en/demo/readme-guide.test.ts`의 책임이다. 이 과제 검사는 README를 읽기만 한다. 생성 담당자가 갱신한 뒤 해당 동기화 검사도 실행한다.

한영 호스트의 소스 인용 검사는 기존 로컬 소스 읽기를 유지하고, 공용 소스는 파일명을 추측하는 대신 등록된 `entryFiles`에서 찾는다. 별도 디렉터리 순회나 캐시는 추가하지 않는다. 한영 불리언 단순화 과제는 단계 실행과 일괄 실행의 일치 외에도 수계산 정답 `p`를 확인한다. 인용 실패는 soft assertion으로 모아 첫 불일치가 나머지 사례의 확인을 가리지 않게 한다.

The bilingual contract test uses a hand-calculated result, not another call to the model or a value read from the guide. Its negative controls demonstrate that synchronized but incorrect documentation is rejected. Failures identify the case, language, step, and failed boundary; actual-result failures include expected and observed values.

등록 수를 62로 고정하거나 새 사례를 기존 사례로 대체하지 않는다. 등록 검사 통과와 과제 성공은 별개다. 아래 과제의 성공을 모든 등록 사례의 모든 단계, 실제 브라우저 또는 Node 서버 실행의 증거로 확대하지 않는다. 기존 개별 화면 검사와 한영 `guide-steps.test.tsx`의 범위는 그대로 유지한다.

## 2026-12-29 지정 범위 후속 검증

목적 분류만 보강하지 않고 `cases.tsx`의 조작 단계에 입력·관찰값·거부 후 유지값을 보강했다. 기존 편집과 staged 변경은 유지하며 공용 backlog·plan·생성 README·색인은 수정하지 않는다. 실행 경로·캐시·입력 순회는 추가하지 않는다.

다음은 **각 언어에서 실제 호스트로 재생하는 과제**다. 언어 간 일치는 정답 근거가 아니다. 영어의 일부 모델은 한국어 구현을 재수출한다.

| 사례 | 고정 입력과 독립 관찰 결과 / 구별하는 실패 |
|---|---|
| peano-arithmetic | 한 단계 뒤 계산: 3×4=12, 두 버튼 비활성화. 안내와 README를 함께 13으로 고쳐도 거부 |
| basic-state | 초기화는 값 0·증가량 1. 각각 초기화한 뒤 일반 값 두 번은 1, 함수형 두 번은 2. 누적 비교의 시작값 혼동 방지 |
| basic-memo | ap→apple, apricot; 무관한 갱신에서 변경 횟수 2 유지; be→berry |
| basic-model-hierarchy | 금액 150, 세율 10→20→21에 총액 165→180→181.5. 하위 출력의 상위 전파 확인 |
| basic-heartbeat | 시작 1초 뒤 1 / 1; 정지 4초 뒤 그대로; 재시작 1초 뒤 1 / 1, 2초 뒤 2 / 2 |
| basic-deadline | 승인 후 원래 기한을 지나도 승인 완료. 2초 뒤 재요청하면 첫 기한에는 승인 요청, 두 번째 기한에 만료 |
| boolean-simplifier | (false∨p)∧¬¬(q∨true)=p. 다른 실행 결과와의 일치만으로 판정하지 않음 |
| selection-totals | 20 이동 후 A=10·B=50·전체 60. B만 표시해 50/60 (83.3%), 분모 변경 후 50/50 (100.0%). 복원 후 30/60씩 |
| selection-lab | 연령 변경 후 Alaska 5→1위; analytics 확장·축소 35→42→35개, 같은 부모 DOM 유지. 안내는 문자 조인·드래그 해제·20행 갱신 결과도 명시 |
| reflective-interpreter | dup은 pair(k,k)에만 적용. pair(x,y)는 other로 diff(x,y). 연료 1은 wrap(same(k), pair(x,y)), trace는 dup @ [0] 한 건 |
| rule-compiler | undo 설치 후 g(42)→f(42). Y를 복원할 수 없는 역규칙은 거부; f(42)·undo 유지, undo-lossy 미설치 |
| strategy-language | repeat→c 두 번; seq 최적화→apply(ab), b 한 번; limit 내부는 그대로, 양쪽 exhausted a·적용 0. 별도 기존 모델 테스트에서 limit(1, apply(ab))의 success b와 대조 |
| mv-patterns | MVP 절전→19 냉방, MVVM +1→20 유지, MVA +1→21 난방. 세 패널 각각의 값을 독립 상수로 확인 |
| subject-oriented-editor | 추가·저장→Hello!·v2; 잠금 후 추가→Hello! 유지·edit 차단; 해제·v1 복원→Hello·v3 |
| role-oriented-bank | 이자→1100, 300 이체→800/800. 한도 100 거부→양쪽 800·확정 이력 1건 유지. 저축 해제→역할 표시만 제거 |

표의 15개 행 중 페아노를 제외한 후속 과제는 14개이며, 계약 파일은 과제 30건(15×2 언어)과 페아노 오류 대조군 8건으로 총 38건이다. 구조 검사로 과제 수를 대신 세지 않는다.

오류 대조군은 두 종류를 구분한다. 페아노의 버튼명·결과·실제 출력·관련 ID 변경은 **검사기의 판별력**을 확인한다(현재 테스트 DOM·README 문자열만 변경). 잠금 편집, 한도 초과 이체, 반복 변수 불일치, 분모 변경, 오래된 기한 취소, 전략 예산 대조는 **실제 도메인 상호작용**이다. 문서 변조를 실제 엔진 변조 실험으로 부르지 않는다.

TDD에서 실제 UI 결과는 맞지만 안내에 Hello!, v3, 800/800, 연료 1의 잔여 항, 거부 후 f(42), 계산 총액·필터 항목·타이머 결과·분모 수치가 빠진 실패를 확인한 뒤 안내를 보완했다. 초기 테스트 전제 중 Reset 후 증가량이 2라는 가정과 Heartbeat 재시작이 기존 순번을 잇는다는 가정은 실제 관측 및 소스와 달라 정정했다. 코어 동작을 이 가정에 맞춰 바꾸지 않았다. 한국어 패널 문구와 전략 Term의 인코딩 표기도 실제 표시 형식에 맞춰 바로잡았다.

추가 안내: counter는 0→1→0→5, team-board는 김 선택·할 일 한 건의 0/1→1/1 완료, benchmark는 checksum 일치·오류 0의 PASS 조건을 적었다. mobility-analytics와 analytics-benchmark는 100,000건 준비·0–24시간 복원·458개 통계 대조·미지원 오류를 적었다. 기존 gallery 화면·모델 테스트, 팀 보드 조작 테스트, benchmark 화면 테스트와 mobility 화면 테스트가 각각의 소비 경계다. mobility 화면 테스트는 Worker 대역을 사용하므로 실제 Worker·GPU 계산 증거가 아니다.

증거 경계: 생성 동기화·전체 예제 테스트·루트 문서 검사·실제 브라우저·Node 서버는 이번 지정 범위의 실행 증거에 포함하지 않는다. 전체 예제 테스트는 typecheck 중 문서 추출물을 생성하므로 실행하지 않고 `tsc --noEmit` 및 지정 파일 lint를 직접 실행한다. 생성 담당자는 `docs:demo-guide`→`docs:examples-index` 후 쓰기 변수를 해제하고 README 동기화 검사를 실행해야 한다. 모든 사례의 모든 단계를 직접 재생했다는 완료 판정은 이 기록만으로 내리지 않는다.

검증 실행 결과(저장소 `examples/` 기준):

- 관련 선택 31파일 **297/297 통과**, `--maxWorkers=2`. 아래 재현 명령의 선택과 동일하다.
- 한영 `demo/main.test.tsx` 별도 실행 **2/2 통과**, `--maxWorkers=2`. 앞선 25파일 묶음에서는 한국어 탐색 테스트가 5초 제한을 초과했다. 묶음 지연의 근본 원인은 미확정이며 두 차례의 별도 탐색 실행은 통과했다. 시간 제한이나 테스트 코드는 변경하지 않았다.
- 생성 없는 `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 통과. 지정 TS/TSX와 기존 guide-observation 유틸리티의 ESLint 통과.
- 지정 변경의 `git diff --check` 통과. git 쓰기·브랜치·worktree·다른 에이전트·push 없음.

31파일 선택 재현(PowerShell):

```powershell
$files = @('demo-guide-contract.test.tsx', 'test-utils/guide-observation.test.ts',
  'feature-catalog.test.ts', 'd3-originals-screen.test.tsx', 'd3-originals.test.ts',
  'selection-states.test.tsx', 'selection-letters.test.tsx')
foreach ($lang in @('ko', 'en')) {
  foreach ($file in @('demo/guide-steps.test.tsx', 'demo/demo-host.test.tsx',
    'mv-patterns/mv-patterns-view.test.tsx', 'subject-oriented-editor/document-view.test.tsx',
    'role-oriented-bank/bank-view.test.tsx', 'strategy-language/strategy.test.ts',
    'basic-heartbeat/demo.test.tsx', 'basic-deadline/demo.test.tsx',
    'selection-totals/selection-totals.test.tsx', 'benchmark/benchmark-view.test.tsx',
    'mobility-analytics/screen.test.tsx', 'analytics-benchmark/screen.test.tsx')) {
    $files += "$lang/$file"
  }
}
node ../scripts/run-vitest.mjs run @files --maxWorkers=2
node ../scripts/run-vitest.mjs run ko/demo/main.test.tsx en/demo/main.test.tsx --maxWorkers=2
```
