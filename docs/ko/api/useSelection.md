# `useSelection<T, C = T, N extends object = object>()`

Model 안에서 같은 키의 대상을 유지하며 데이터를 연결합니다. 렌더링은 뷰가 담당합니다.

```ts
function useSelection<T, C = T, N extends object = object>(): SelectionTool<T, C, N>
```

## 인자

인자는 없습니다. `T`는 루트 datum, `C`는 자식 datum, `N`은 루트 대상 객체 타입입니다. Model 최상위에서 호출합니다.

## 반환값

재평가 사이에 유지되는 `SelectionTool<T, C, N>`을 반환합니다.

| 멤버 | 반환값과 역할 |
| --- | --- |
| `document`, `createDocument<U, V = U, O extends object = object>()` | 기본 Tree와 매번 새로 만드는 독립 Tree입니다. |
| `select(values)` | iterable·배열형 입력으로 별도 Selection을 만듭니다. |
| `dimension(read)`, `measure(read)` | 그룹 키와 유한 수치의 계산 참조를 만듭니다. |
| `index(key, group, value)` | `upsert`, `get`, `delete`, `sum`을 제공하는 증분 인덱스입니다. |
| `derive(dependencies, compute)` | 같은 도구의 Measure로 파생 Measure를 만듭니다. |
| `aggregate(rows, group, value, options?)` | 그룹 합계·실제 실행 경로·선택적 이유를 담은 Promise입니다. |
| `window(rows, group, value, options?)` | 누적합·이전 값·순위·시간 구간 합계의 읽기 전용 행 목록입니다. |
| `latestAggregate(publish)` | 최신 결과만 발행하는 `run(compute)`와 `dispose()`를 제공합니다. |

## 동작

| 호출 | 인자와 결과 |
| --- | --- |
| `document.selectAll(test?)` | 루트마다 `(datum, index, group) => boolean` 조건을 적용합니다. 생략하면 모든 루트를 선택합니다. 예: `document.selectAll(row => row.id === "B")`. |
| `rows.selectAll()` | 각 부모의 현재 자식을 별도 그룹으로 선택합니다. |
| `rows.selectAll(select)` | `(datum, index, group)`에서 대상 목록(iterable·배열형)을 반환합니다. `null`·`undefined`는 빈 그룹입니다. 예: `rows.selectAll(function () { return document.children(this) })`. |
| `select(fn)`, `selectChild(test?)`, `selectChildren(test?)`, `filter(test)` | 단일 대상·첫 자식·자식 목록·조건을 통과한 대상을 선택합니다. |
| `data(rows, key?)`, `enter()`, `exit()`, `join(enter, update?, exit?)` | 입력을 연결하고 생성·유지·이탈 대상을 처리합니다. |
| `append(create)`, `insert(create, before?)`, `remove()`, `clone(deep?)` | 대상을 생성·삽입·제거·복제합니다. |
| `sort(compare?)`, `order()`, `raise()`, `lower()` | 선택 또는 부모의 순서를 조정합니다. |
| `datum(value?)`, `property(name, value?)`, `each(visit)` | 연결 값·속성을 읽거나 쓰고 대상을 방문합니다. 읽기와 쓰기는 인자 개수로 구분합니다. |
| `node()`, `nodes()`, `size()`, `empty()` | 첫 대상 또는 null, 대상 배열, 개수, 비어 있는지를 반환합니다. |
| `merge(other)`, `selection()`, `call(fn, ...args)` | 빈 위치를 병합하거나 같은 선택을 반환합니다. `call`은 선택을 첫 인자로 전달합니다. |

### 선택과 수명

`property(name, value)`는 `false`·`0`·빈 문자열을 저장하고 `null`·`undefined`이면 속성을 삭제합니다. `property(name)`은 첫 대상의 속성을 읽으며 없는 속성은 `undefined`입니다. 빈 Selection의 `node()`는 `null`이고 `property(name)`·`datum()` 읽기는 `TypeError`를 던집니다. `each(function (datum) { ... })`에서는 대상 객체의 속성과 getter·setter를 사용할 수 있습니다.

`enter.filter(test).append(create)`는 조건을 통과한 대상만 만듭니다. `enter.append(create).filter(test)`는 모두 만든 뒤 반환할 대상만 좁히므로 다음 조인의 enter 집합은 다를 수 있습니다.

`T`는 루트의 datum 타입, `C`는 자식의 datum 타입, `N`은 루트 대상 객체의 타입입니다. [원 예제](../../../examples/ko/basic-selection/demo.tsx)에서 `useSelection<Row, Row, Circle>()`은 Row를 Circle 인스턴스에 연결합니다.

Model 최상위에서 호출합니다. 도구와 기본 `document`는 재평가해도 유지됩니다. `createDocument()`는 매번 독립적인 문서를 만듭니다. 다시 쓸 문서는 [useMutable](./useMutable.md) 등에 보관합니다. `select(values)`는 별도 계산 집합을 만듭니다. 편집은 평가 밖에서 실행하며 소유 Model이 종료되면 편집 권한도 끝납니다.

- `document.selectAll()`은 현재 루트 대상을 선택합니다. `rows.selectAll()`은 각 부모의 현재 자식을 별도 그룹으로 선택합니다. `document.selectAll(test)`는 불리언 조건을 받고, `rows.selectAll(select)`는 대상 목록 또는 `null`·`undefined`를 반환하는 함수를 받습니다. 조건으로 좁히려면 `filter(test)`를 사용합니다.
- `each`, `filter`, `property`의 함수는 `(datum, index, group)`을 받고 일반 함수 안에서 `this`는 `group[index]`입니다. 인덱스는 그룹별로 시작합니다. `filter` 결과는 그룹 안에서 인덱스를 다시 매깁니다.
- `node()`는 첫 대상 또는 null, `nodes()`와 `data()`는 각각 대상과 입력값의 배열을 반환합니다. `size()`와 `empty()`는 전체 개수와 비어 있는지를 알려줍니다. `call(fn, ...args)`는 선택을 첫 인자로 전달한 뒤 같은 선택을 반환합니다.
- 선택은 당시 구성원을 유지합니다. `sort(compare)`는 새 선택을 반환하고 부모의 순서를 바꿉니다. `order()`는 선택 순서를 부모에 반영합니다. 부분 조인과 `remove()`는 선택하지 않은 형제를 보존합니다.

- `select(fn)`과 `selectChild(test)`는 위치를 유지하며 하나씩 고르고 원래 대상의 datum을 선택한 객체에 전달합니다. `selectChildren(test)`는 조건을 만족하는 자식들을 각자의 datum과 함께 선택합니다. 두 자식 선택 함수의 조건은 자식 객체, 위치, 형제 목록을 받습니다.
- `append(create)`는 부모에 자식을 추가합니다. enter에서 호출하면 다음 유지 대상 앞에 삽입합니다. `insert(create, before)`는 before가 고른 대상 앞에, 지정하지 않으면 뒤에 넣습니다. `raise()`와 `lower()`는 각각 맨 뒤와 맨 앞으로 이동합니다. `clone(deep)`을 쓰려면 대상이 `cloneNode(deep)`을 구현해야 합니다.
- `selection()`은 같은 선택을 반환합니다. `merge(other)`는 왼쪽 그룹의 빈 자리를 오른쪽의 같은 위치에서 채웁니다. 필터링으로 위치가 바뀌면 병합 결과도 달라집니다.

### 데이터와 조인

- `data(rows, key?)`는 배열형 객체, TypedArray, iterable 또는 부모마다 입력을 반환하는 함수를 받습니다. 공급 함수의 `this`는 부모이며 인자는 부모 datum, 그룹 번호, 부모 목록입니다. 일회성 제너레이터는 부모마다 새로 만드세요.
- 기본은 위치 대응입니다. 키 함수는 먼저 기존 대상에서, 이어서 새 입력에서 호출됩니다. 기존 대상에서는 `this`가 대상이고 세 번째 인자가 대상 그룹입니다. 새 입력에서는 각각 부모와 입력 목록입니다. 문자열로 바꾼 키가 같으면 첫 쌍만 연결합니다.
- `const update = rows.data(input, key)`에서 반환값이 유지 대상의 선택입니다. `update.enter()`는 생성 후보, `update.exit()`는 이탈 대상을 선택합니다. 유지 대상의 datum은 바인딩할 때 교체됩니다.
- `join(enter, update, exit)`은 빈 집합도 포함해 지정한 함수를 각각 한 번씩 순서대로 호출합니다. enter와 update가 반환한 선택을 그룹의 같은 위치에서 병합하고 순서를 반영합니다. 겹치면 enter가 우선합니다. update를 생략하면 유지 대상을 그대로 사용합니다.
- exit를 생략하면 이탈 대상을 모두 제거합니다. 지정하면 `exit => exit.filter(test).remove()`처럼 제거 대상을 직접 고릅니다. 남겨 둔 이탈 대상은 조인 결과에서 빠지고 부모에서는 다시 선택됩니다. 보관한 선택은 같은 객체를 가리키므로 뒤늦게 제거하기 전에 대상이 다시 쓰이는지 확인하세요.
- 생성 함수가 두 번째 항목에서 예외를 던지면 첫 번째로 추가한 대상은 남습니다. 실패한 연산을 재시도할 때는 부모에서 현재 대상을 다시 선택합니다.

### 발행과 화면

소유 Model이 `publish(document)`를 호출할 때마다 [useSnapshot](./useSnapshot.md)은 새 문서 참조를 전달합니다. `document.selection`은 현재 루트를 순회하는 동일한 객체입니다. 각 대상의 `__data__`와 `document.children(node)`를 읽을 수 있습니다. `parent(node)`는 부모를 찾고 `values()`와 `size`는 모든 깊이의 대상 순회와 개수 확인에 사용합니다. 일반 객체로 문서를 감싸면 이 발행 처리는 적용되지 않습니다.

변경만으로는 알림이 없습니다. 이전에 받은 문서도 같은 대상을 공유하므로 다른 렌더에서 변경을 먼저 볼 수 있습니다. 과거 시점의 값이 필요하면 별도로 보관하세요. memo 자식에는 변경된 원시값이나 새 외곽도 전달합니다.

## 예제

행은 id로, 셀은 행마다 위치로 연결합니다. 발행 후 첫 행의 셀 값은 10과 20입니다.

```ts
import type { SelectionTool } from "behavon"

type Row = { id: string, cells: readonly number[] }
const table = Behavon.createId(Behavon.SnapshotType<SelectionTool<Row, number>["document"]>())

function Table(rows: readonly Row[]): undefined {
  const tool = Behavon.useSelection<Row, number>()
  const [, publish] = Behavon.useSnapshot(table)
  Behavon.useEffect(() => {
    const doc = tool.document
    const joined = doc.selectAll().data(rows, row => row.id)
      .join(enter => enter.append(row => ({ id: row.id })))
    joined.selectAll().data(row => row.cells)
      .join(enter => enter.append(() => ({})))
    publish(doc)
  }, [tool, rows, publish])
  return undefined
}

const model = Behavon.createModel(Table, [{ id: "B", cells: [10, 20] }])
```

[Selection 실행 예제](../../../examples/ko/selection-lab/README.md) · [React 조인 예제](../../../examples/ko/basic-selection/README.md)

## Dimension·합계·실행 경로

같은 도구는 `dimension(read)`, `measure(read)`, `index(key, dimension, measure)`, `aggregate(selection, dimension, measure, options?)`를 제공합니다. Dimension과 Measure는 서로 구분되는 불투명 참조이며 생성한 도구에 속합니다. 다른 도구의 참조는 거부합니다. 기본 그룹 합계 외에 파생 Measure·순위·시간 구간 계산은 아래 `derive`·`window`를 사용합니다.

```ts
type Reading = { id: number; group: string; value: number }
function Totals() {
  const tool = Behavon.useSelection<Reading>()
  const totals = Behavon.useMemo(() => {
    const group = tool.dimension(row => row.group)
    const amount = tool.measure(row => row.value)
    return { group, amount, index: tool.index(row => row.id, group, amount) }
  }, [tool])
  Behavon.useEffect(() => {
    totals.index.upsert({ id: 1, group: "A", value: 10 })
    totals.index.upsert({ id: 2, group: "A", value: 20 })
    totals.index.upsert({ id: 3, group: "B", value: 30 })
    totals.index.upsert({ id: 2, group: "B", value: 20 })
    console.log(totals.index.sum("A"), totals.index.sum("B")) // 10, 50
  }, [totals])
  return undefined
}
```

`index.upsert(datum)`은 `__data__`를 가진 대상을 반환합니다. 전역 키가 같으면 그룹을 옮겨도 같은 대상과 사용자 속성을 유지합니다. `get(key)`는 대상 또는 undefined, `delete(key)`는 존재 여부를 반환합니다. 삭제 후 재진입하면 새 대상입니다. 키와 그룹은 Map 동등성을 사용합니다(숫자 1과 문자열 "1"은 다르고 NaN은 같으며 부호 있는 0은 같고 객체는 정체성으로 비교합니다). 일반 조인의 문자열 키와 다릅니다. 없는 그룹·비워진 그룹의 `sum(group)`은 undefined이고 비어 있지 않은 영합 그룹은 0입니다. datum을 직접 바꿔도 upsert 전에는 반영되지 않습니다. 인덱스는 문서 조인과 독립적이며 Snapshot 알림을 보내지 않습니다.

인덱스 합계는 유한 binary64 입력을 DataView로 해독하여 2^-1074의 BigInt 배수로 정확히 누적합니다. `sum`은 정확한 합을 binary64로 한 번만 반올림하며 가장 가까운 값과 ties-to-even을 사용합니다. [1e40, 1e20, 1]에서 앞의 두 값을 제거하면 1이 남습니다. 음수와 비정규 수도 누적기에 보존합니다. 변경 그룹마다 허용된 합계 기준 최대 2098 크기 비트의 보조 저장소를 쓰며 행 수에 무관하고 저장 행을 다시 순회하지 않습니다. 비유한 입력과 infinity로 반올림되는 중간 합계는 갱신 전에 거부합니다. 삽입·교체·이동·삭제 실패 시 항목·대상·그룹 합계를 유지합니다. 교체는 기존 값을 뺀 중간 합계도 검사합니다. 정확한 0은 +0이며 부호 보존은 보장하지 않습니다.

`await tool.aggregate(tool.select(data), group, amount, { backend: "js", precision: "f64" })`는 `{ groups: ReadonlyMap, backend, reason? }`를 반환합니다. 그룹은 처음 만난 순서이며 빈 입력은 빈 Map입니다. Model 평가 밖에서 호출합니다. 그룹·값 콜백은 첫 중단 전에 동기로 완료되어 수치를 캡처하므로 이후 datum 변경은 해당 호출에 영향을 주지 않습니다. 단독 `aggregate`에는 자동 발행·취소 핸들·최신 요청 판정이 없습니다. 아래 `latestAggregate` 또는 [selection-totals Model](../../../examples/selection-totals.ts)처럼 세대 번호와 종료 검사를 사용해 오래된 완료를 버리고 await 뒤 useSnapshot으로 발행합니다. 소유 Model 종료 후 대기 중 집계와 인덱스·도구 연산은 거부합니다. 이미 반환된 Map은 읽을 수 있습니다. ReadonlyMap은 타입 계약이며 런타임 불변 Map은 아닙니다.

| 옵션 | 실제 동작 |
| --- | --- |
| `backend: "js"` | 순차 그룹 합계이며 기본 정밀도는 `"f64"`입니다. |
| `backend: "wasm"` | 내장 WebAssembly SIMD 커널을 강제하며 명시적 `precision: "f32"`와 SIMD 지원이 필요합니다. |
| `backend: "webgpu"` | WebGPU compute를 강제하며 명시적 `precision: "f32"`와 지원되는 보안 브라우저 환경의 adapter가 필요합니다. |
| `backend: "auto"` (기본) | f32도 기본은 JS 단일 순회입니다. 호출자 보정 기준을 지정하면 해당 f32 그룹에서 WebGPU → Wasm SIMD → JS 순서로 시도합니다. |
| `minRowsForWebGPU`, `minRowsForWasm` | 호출자가 각각 보정하는 양의 안전 정수이며 그룹별 행 수에 적용합니다. auto/f32에서 지정한 기준 이상인 경로만 활성화합니다. 생략한 기준의 가속 경로는 자동 선택하지 않습니다. 강제 모드는 기준을 무시합니다. 보편적인 속도 분기점은 제공하지 않습니다. |

강제 가속 실패는 대체하지 않고 거부합니다. 빈 강제 입력은 가속 실행이 없으므로 JS와 이유를 반환합니다. `backend`는 실제 실행 경로이며 그룹들이 서로 다른 경로로 완료되면 `"mixed"`를 반환합니다. `reason`에는 선택 경로와 가속 실패 이유를 기록합니다. auto는 실패한 그룹을 이미 저장한 f32 청크에서 다음 적합 경로로 다시 계산하며 그룹·값 콜백을 재호출하지 않습니다. 실패한 가속 경로는 해당 호출의 나머지 그룹에서도 비활성화합니다. 입력·산술 오버플로·소유자 수명 오류는 대체하지 않고 거부합니다.

WASM 강제 또는 WASM 기준만 지정한 f32 집계는 그룹별로 1·2·4…256개씩 고정 배열을 할당하고 256개 블록을 한 번 더 사용한 뒤 최대 16,384개까지 두 배씩 늘립니다. 마지막 배열은 사용한 부분만 합산합니다. 메타데이터를 제외하면 단일 값은 4바이트이며 전체 N개는 4N 이상 8N 미만 바이트를 사용합니다(N > 0). WebGPU 강제 또는 GPU 기준이 있는 f32 집계는 크기 조절 가능한 ArrayBuffer를 사용하며 값당 4바이트, 청크당 최대 256개입니다. JS·기본 auto에는 타입 배열 입력 복사가 없습니다. Wasm은 모듈 수준의 고정 한 페이지 커널을 재사용합니다. GPU는 aggregate 호출마다 전용 장치와 파이프라인을 지연 획득하고 청크·그룹 간 재사용합니다. 최대 256개 청크(65,536개 값)를 한 번에 제출하며 고정 크기 스테이징 배열과 GPU 버퍼를 재사용합니다. 호출 종료 시 버퍼와 장치를 해제합니다. 파이프라인 컴파일·검증·매핑과 읽기를 장치 손실과 경합시켜 대기 작업도 거부하고 정리합니다. 비동기 경계에서 소유자 수명을 확인하며, 미완료 어댑터 요청을 외부에서 즉시 중단하는 취소 신호는 없습니다. 실패 후 늦게 완료된 매핑도 해제합니다.

aggregate 옵션에 `timing: true`를 주면 `result.timing`에 GPU 쓰기·인코딩·제출·매핑·CPU 병합 시간(ms), 횟수와 전송 바이트를 기록합니다. `timing: "timestamp"`는 지원 장치에서 `gpuMs`를 추가하며 매핑이 한 번 더 필요합니다. 값이 없으면 미측정입니다. 구간은 겹칠 수 있습니다. 연속된 작은 그룹은 같은 제출에 묶되 그룹 순서와 그룹 내부 f32 누적 순서를 유지합니다.

기준 지정 전 초기화·업로드·축약·읽기까지 포함한 실제 작업과 장치의 비용을 보정해야 합니다. 전달된 Edge 측정에서는 32768행까지 JS가 GPU와 Wasm보다 빨랐으며, 이 관측으로 보편적인 교차점을 정하지 않습니다.

집계 입력·결과는 유한값이어야 합니다. f32는 입력·연산을 반올림하며 유효 십진 자릿수는 약 7자리이고 변환 오버플로는 거부합니다. JS는 선택 순서, SIMD는 네 lane, GPU는 청크당 64 lane 트리로 축약합니다. 상쇄와 청크 경계에 따라 합이 달라질 수 있고 백엔드 간 정확 일치나 일반 오차 허용치는 보장하지 않습니다. 집계는 정확한 인덱스 누적과 별개이며 동일한 반올림 계약을 제공하지 않습니다. 민감한 판정 경계에 f32를 쓰려면 응용별 오차 분석이 필요합니다.

[한·영 selection-totals 예제](../../../examples/ko/selection-totals/README.md)는 그룹 합을 표시와 비율에 재사용합니다. 20 이동으로 30/30→10/50, 전체 60을 유지하며 B만 표시하면 분모 선택에 따라 50/60 또는 50/50입니다. 요청·실제 경로, 오류와 이유를 표시합니다. 세 행 예제는 동작 확인용이며 성능 비교가 아닙니다.

### 파생 Measure, 그룹 윈도와 최신 목표

`tool.derive([measureA, measureB], (a, b) => a + b)`로 같은 tool의 수치 의존성을 선언합니다. 연산마다 각 행의 의존 Measure를 한 번만 평가하므로 중복 참조도 재사용합니다. 선언 시 의존 목록을 보존하고 이미 등록한 참조만 허용하므로 전방 참조와 순환은 구성할 수 없습니다. 입력·계산값·합계의 비유한 수치는 거부합니다.

`tool.window(rows, group, value, { time, from, to })`는 선택 순서의 읽기 전용 행 출력을 반환합니다. 필드는 `node`, `group`, `value`, `order`, `running`, `previous`, `rank`, `timeTotal`입니다. 누적합과 이전 값은 그룹 내부 선택 순서를 따르며 첫 이전 값은 `null`입니다. 순위는 선택 순서와 무관한 내림차순 경쟁 순위입니다(9, 9, 3 → 1, 1, 3). 선택적 시간 구간은 양끝을 포함하며 `timeTotal`은 해당 구간의 그룹 합계입니다. 구간을 생략하면 `null`입니다. 이전 호출의 이력을 추정하지 않습니다. 빈 그룹은 출력 행과 집계 항목이 없으므로 명시적 0이 필요하면 `groups.get(key) ?? 0`을 사용합니다. 결측값은 평가 전에 명시적으로 필터링합니다. 그룹 키는 Map 정체성을 사용하여 숫자와 문자열을 구별합니다.

윈도는 입력을 한 번 순회하고 직접 출력 필드와 그룹 상태만 보유합니다. 순위 계산은 출력 자체를 정렬한 뒤 선택 순서를 복원하며 입력 행을 복사하거나 캐시하지 않습니다. 출력의 node는 애플리케이션 대상을 참조합니다.

관리 콜백에서 지속적으로 재사용할 `tool.latestAggregate(publish)` 목표를 만듭니다. `run(() => tool.aggregate(rows, group, value))`은 여전히 최신 요청이고 발행 콜백을 실행했을 때만 `true`를 반환합니다. 새 요청 또는 `goal.dispose()`는 이전 완료를 차단하여 `false`를 반환합니다. 현재 요청의 오류는 reject합니다. Model 종료 후 발행도 차단합니다. 발행 콜백에서 기존 관리 setter나 Signal을 호출하여 Model을 발행할 수 있습니다. 같은 발행 대상에는 같은 목표를 재사용하고 대상 교체 시 dispose합니다. `aggregate` 단독 호출은 중단 전에 값을 캡처하지만 자동 발행이나 이후 입력 직접 변경 감지는 하지 않으므로 편집 후 새 요청을 제출합니다.
