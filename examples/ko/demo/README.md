# 데모 앱

난이도와 별도로 각 카드와 사례 첫 화면에 주목적을 표시합니다. API 학습은 호출과 결과, 기능 통합은 API 사이의 연결, 문제 해결은 상황과 조작 결과, 아키텍처 학습은 설계 선택, 검증·실험은 기준값과 비교 결과에 초점을 둡니다. `basic-selection`에서 선택과 조인을 익힌 뒤 `selection-totals`에서 그룹 합계와 전체·표시 분모를 구분할 수 있습니다.

61개 전체 사례를 브라우저에서 길잡이 홈 화면과 다중 테마 키워드 필터로 탐색·실행합니다.

## 실행

```sh
# 저장소 루트에서 behavon을 먼저 빌드합니다
npm run build

cd examples
npm install
npm run demo:ko
```

해시 없이 열면 추천 6단계 시작 코스와 전체 카드 길잡이 화면이 먼저 나오고, 주소창의 `#counter`처럼 고정 사례 `id`로 바로 열 수도 있습니다.

## 보여 주는 기능

- **자체 설명형 길잡이(Overview) 첫 화면**: README를 먼저 읽지 않고 들어와도 **추천 6단계 시작 코스**와 각 예제의 **고정 `id` · 공식 제목 · 언제 보는가(`whenToRead`) · 테마 키워드**가 카드 형태로 한눈에 보입니다.
- **14개 다중 테마·키워드 칩 필터**: `핵심 메커니즘`(상태·React·조립·비동기·시간), `적용·시스템 영역`(대규모 배열·트랜잭션·D3 시각화·게임/시뮬레이션·서버·아키텍처·디버깅), `규칙·언어 전문 영역`(상태기계·논리/언어 구현) 키워드 칩을 하나 이상 눌러 교집합으로 즉시 추려 봅니다. 각 칩에는 남는 예제 수가 실시간 표시됩니다.
- **일관된 학습 가이드와 에디터 소스 연결**: 사례 화면 상단에서 `id`와 공식 제목, **언제 보는가**, 클릭 가능한 **테마 키워드**, **핵심 소스 경로(`examples/...`)**, 그리고 6가지 학습 질문(**1. 목적 · 2. 사용 기능 · 3. 선행 지식 · 4. 실행과 관찰 · 5. 직접 해보기 · 6. 관련 예제**)을 보여 줍니다.
- **안전한 화면·Model 전환**: 다음 화면(다른 사례 또는 전체 길잡이 홈)을 `flushSync`로 먼저 그린 뒤 이전 화면이 내려간 것을 확인하고 이전 Model을 `dispose()`합니다. '처음부터 다시'를 누르면 같은 사례의 Model과 화면을 새로 만듭니다.
- **브라우저 시뮬레이션 서비스**: 바깥 서비스(검색·업로드·DB·견적·WebSocket 채팅·API 서버 Gateway)는 브라우저 인메모리 시뮬레이터(`browser-services.ts` 및 각 뷰 어댑터)로 바로 실행해 볼 수 있으며, Node 전용 실행 코드도 각 예제 폴더에 그대로 함께 들어 있습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [../../catalog.ts](../../catalog.ts) | 61개 예제의 공식 제목, `whenToRead`, 14개 정규 태그, 핵심 파일 경로, 추천 시작 코스의 단일 원본. |
| [../../demo-overview.tsx](../../demo-overview.tsx) | 한·영 공용 `DemoOverview` 길잡이 홈 화면과 다중 키워드·분류·검색 필터링 함수. |
| [cases.tsx](./cases.tsx) | 사례별 실행 가이드(`guide`)와 Model·화면 생성 및 정리(`create`). 제목과 태그 메타데이터는 `catalog.ts`에서 주입됩니다. |
| [demo-guide.tsx](./demo-guide.tsx) | `DemoGuideView`: 사례 상단의 진입 이유, 태그, 핵심 소스 경로, 6단계 학습 가이드를 그리는 컴포넌트. |
| [demo-host.tsx](./demo-host.tsx) | `createDemoHost`: React root 하나에서 길잡이 홈 또는 사례 화면을 전환하고 이전 Model을 안전하게 정리합니다. |
| [browser-services.ts](./browser-services.ts) | 검색·업로드·DB·견적·채팅의 브라우저용 가짜 서비스. |
| [main.tsx](./main.tsx), [index.html](./index.html) | 전체 길잡이 버튼, 14개 키워드 칩 바, 분류·검색·사례 선택 상자, '처음부터 다시', 주소 `#id` 동기화. |
| [vite.config.ts](./vite.config.ts) | `npm run demo:ko`의 설정. |
| [demo-host.test.tsx](./demo-host.test.tsx) | 화면 전환 및 길잡이 홈 복귀 시 Model 정리, 같은 사례 재시작, 모든 사례 열기/닫기, 가이드 인용 코드 대조를 확인합니다. |
| [guide-steps.test.tsx](./guide-steps.test.tsx) | 설명의 "해 볼 것"을 실제 데모 사례 화면에서 순서대로 따라 해 검증합니다. |
| [readme-guide.test.ts](./readme-guide.test.ts) | 루트 `examples/README.md`, 한·영 `README.md`의 카탈로그 색인 블록, 개별 예제 README의 `demo-guide` 블록이 `catalog.ts`·`cases.tsx`와 일치하는지 확인합니다. |
| [main.test.tsx](./main.test.tsx) | `index.html`과 `main.tsx`를 jsdom에 불러 길잡이 첫 화면, 다중 태그 교집합 필터링, 빈 결과 초기화, 사례 이동과 홈 복귀를 검증합니다. |
| [browser-services.test.ts](./browser-services.test.ts) | 가짜 서비스의 응답과 취소를 확인합니다. |
