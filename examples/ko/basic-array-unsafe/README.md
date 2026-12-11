# 기초: TypedArray 제자리 갱신 (setAt.unsafe)

`Float32Array` 버퍼를 복사 없이 제자리에서 고치고 `dirty.mark`·`dirty.unmark`로 변경 기록을 직접 제어합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-array-unsafe` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: Float32Array 같은 숫자 버퍼를 복사 없이 제자리에서 고치면서 변경 인덱스만 수동 표시하고 싶을 때
- **테마 키워드**: `#대규모 배열·고속 계산`
<!-- catalog-meta:end -->

1. **목적**: 대용량 배열이나 `TypedArray`에서 복사·비교 비용을 없애는 [`setAt.unsafe`](../../../docs/ko/api/useArrayState.md#setatunsafe-배열을-제자리에서-고치기) 계약, `dirty.mark`·`dirty.unmark` 기록 규칙, 그리고 참조가 바뀌지 않을 때 `[dirty, values]`를 의존성에 함께 두는 이유를 익힙니다.
2. **사용 기능**: [`useArrayState`](../../../docs/ko/api/useArrayState.md) (`setAt.unsafe`, `dirty.mark`, `dirty.unmark`), [`useMutable`](../../../docs/ko/api/useMutable.md), [`useEffect`](../../../docs/ko/api/useEffect.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md).
3. **선행 지식**: [`basic-array-state`](../basic-array-state/)에서 일반 `setAt`의 복사 기반 참조 보존과 `dirty.indices()` 동작을 먼저 확인합니다.
4. **실행과 관찰**: '1번 칸 +5 (mark)'를 누르면 같은 `Float32Array` 인스턴스를 제자리에서 수정하면서 `dirty.mark(1)` 때문에 Effect가 실행되어 발행 횟수가 2가 됩니다. '1번 칸 복원 후 unmark'를 누르면 값을 원래대로 되돌리고 `dirty.unmark(1)`로 표시를 지우므로 확정과 Effect 재실행이 일어나지 않아 발행 횟수가 2로 유지됩니다.
5. **직접 해보기**: `useEffect` 의존성에서 `dirty`를 빼거나, `addInPlace`에서 `dirty.mark(index)` 호출을 지워 보면 배열 참조가 그대로여서 변경이 전파되지 않는 것을 확인할 수 있습니다.
6. **관련 예제**: 안전한 복사 기반 배열 갱신을 다루는 [`basic-array-state`](../basic-array-state/), 고빈도 시뮬레이션 버퍼를 다루는 [ECS 물리·군집 시뮬레이션 실험실](../ecs/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: TypedArray 제자리 갱신 (setAt.unsafe)' 사례를 열고 다음을 해 봅니다.

1. '1번 칸 +5 (mark)'를 눌러 배열 참조 복사 없이 1번 인덱스가 dirty로 발행되는지 확인합니다.
2. '3번 칸 +10 (mark)'를 눌러 3번 인덱스가 발행되는지 확인합니다.
3. '1번 칸 복원 후 unmark'를 눌러 mark 후 같은 경로를 unmark하면 변경 목록에서 빠지는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-array-unsafe.ts](./basic-array-unsafe.ts) | `UnsafeFloatBuffer` Model과 `UnsafeBufferPort`. `Float32Array`를 `setAt.unsafe`로 갱신합니다. |
| [basic-array-unsafe-view.tsx](./basic-array-unsafe-view.tsx) | `BasicArrayUnsafeView` React 컴포넌트. 샘플 값, `dirty.indices()`, 발행 횟수를 표시합니다. |
| [basic-array-unsafe.test.ts](./basic-array-unsafe.test.ts) | `Float32Array` 참조 유지, `mark` 발행, `unmark` 시 미확정을 검증합니다. |
| [basic-array-unsafe-view.test.tsx](./basic-array-unsafe-view.test.tsx) | 화면 버튼으로 `mark`와 `unmark` 동작 차이를 검증합니다. |

## 사용

```tsx
const buffer = Behavon.createModel(UnsafeFloatBuffer, undefined)
root.render(<BasicArrayUnsafeView buffer={buffer} />)
// 화면을 내린 뒤
buffer.dispose()
```
