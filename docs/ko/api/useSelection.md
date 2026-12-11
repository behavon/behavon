# `useSelection<T, C = T, N extends object = object>()`

Model 안에서 같은 키의 대상을 유지하며 데이터를 연결합니다. 렌더링은 뷰가 담당합니다.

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

## D3 예제의 데이터 처리

[원본 5종과 React 비교](../../../examples/ko/selection-lab/README.md)에서 동일 키의 재사용, 실제 연령대 순위, Flare의 접기·펼치기, 인물 관계망과 실시간 시계열을 확인합니다. [문자 예제](../../../examples/selection-letters.tsx)에서 ABC 다음 BCD를 선택하면 B와 C가 유지됩니다. 다섯 예제는 D3를 설치하지 않고 실행합니다.

위 예제에서 `row`는 입력값(datum)이고 `append`가 반환하는 `{ id: row.id }`는 Model이 계속 사용할 대상 객체입니다. 같은 키로 새 행을 연결하면 대상과 직접 추가한 속성은 유지되고 `__data__`가 새 입력을 가리킵니다. React가 그 객체를 읽어 화면을 그립니다.

- `enter.filter(test).append(create)`는 조건을 통과한 대상만 만듭니다. `enter.append(create).filter(test)`는 모두 만든 다음 반환할 대상을 고릅니다. 빈 부모에 A와 B를 입력하고 A만 고르면 두 결과 모두 A지만 다음 조인에서 B가 새로 들어오는 경우는 전자뿐입니다.
- `selection.property("selected", d => d.score >= 80)`은 각 대상에 계산한 값을 씁니다. `property("selected")`는 첫 대상의 값을 읽습니다. `false`, `0`, 빈 문자열은 저장하고 null이나 undefined를 쓰면 속성을 삭제합니다.
- 한 입력으로 여러 속성을 설정하려면 `each(function (d) { this.x = d.score * 2; this.label = String(d.score) })`처럼 작성합니다. 대상 객체에 정의한 getter와 setter도 동작합니다. `datum()`은 첫 대상의 연결 값을 읽고 `datum(value)`는 각 대상의 연결 값을 설정합니다.
- 빈 Selection에서 `node()`는 `null`을 반환하고 `property(name)`과 `datum()`은 `TypeError`를 던집니다. 첫 대상에 해당 속성이 없으면 `undefined`를 반환합니다.

## 순위에서 연결망까지

[실행 예제](../../../examples/ko/selection-lab/README.md)에서 다음 관측을 누르면 C가 빠지고 D가 들어옵니다. B는 같은 대상에서 2위 → 1위, 연속 1회 → 2회가 됩니다. [Model](../../../examples/selection-lab.ts)은 40점 이상을 정렬하고 `exit()`로 이탈 지점의 연속 기록을 초기화한 뒤 기본 제거를 적용합니다. `join`의 enter는 위치와 속도를 초기화하고 update는 연속 횟수를 늘립니다.

`each`가 순위를 정하고 지역별 하위 조인과 간선 조인의 입력을 만듭니다. 가장 높은 점수의 지점이 연결 중심입니다. 지역 합계로 정한 인력 중심은 계산에만 사용합니다. 지점과 간선의 루트 목록, 지역 문서를 한 프레임으로 발행해 [React 뷰](../../../examples/selection-lab-screen.tsx)가 같은 관측의 순위·트리·좌표를 함께 읽습니다. 이 프레임은 과거 데이터 보관용이 아닙니다.

## React에서 D3 조인 확인하기

[D3의 데이터 조인](https://d3js.org/d3-selection/joining)에서 표 예제의 4×4 입력을 사용하고 원 예제에는 키와 위치 변경을 추가했습니다. Model이 조인하고 React가 `useSyncExternalStore`로 읽어 그립니다.

[실행 예제](../../../examples/ko/basic-selection/README.md)에서 A, B → 발행 → B, C → 발행 → C, B → 발행 순서로 누릅니다. B의 값은 10 → 20 → 25로 바뀌고 같은 원이 유지됩니다. **셀 변경**으로 첫 행의 두 번째 셀이 5871에서 42로 바뀌고 행별 셀 수는 2, 0, 4, 5가 됩니다. **원본 복원**으로 16개 값을 복구합니다.

## 선택과 수명

`T`는 루트의 datum 타입, `C`는 자식의 datum 타입, `N`은 루트 대상 객체의 타입입니다. [원 예제](../../../examples/ko/basic-selection/demo.tsx)에서 `useSelection<Row, Row, Circle>()`은 Row를 Circle 인스턴스에 연결합니다.

Model 최상위에서 호출합니다. 도구와 기본 `document`는 재평가해도 유지됩니다. `createDocument()`는 매번 독립적인 문서를 만듭니다. 다시 쓸 문서는 [useMutable](./useMutable.md) 등에 보관합니다. `select(values)`는 별도 계산 집합을 만듭니다. 편집은 평가 밖에서 실행하며 소유 Model이 종료되면 편집 권한도 끝납니다.

- `document.selectAll()`은 현재 루트 대상을 선택합니다. `rows.selectAll()`은 각 부모의 현재 자식을 별도 그룹으로 선택합니다. `selectAll(fn)`의 함수는 선택할 대상 목록을 반환합니다. 조건으로 좁히려면 `filter(test)`를 사용합니다.
- `each`, `filter`, `property`의 함수는 `(datum, index, group)`을 받고 일반 함수 안에서 `this`는 `group[index]`입니다. 인덱스는 그룹별로 시작합니다. `filter` 결과는 그룹 안에서 인덱스를 다시 매깁니다.
- `node()`는 첫 대상 또는 null, `nodes()`와 `data()`는 각각 대상과 입력값의 배열을 반환합니다. `size()`와 `empty()`는 전체 개수와 비어 있는지를 알려줍니다. `call(fn, ...args)`는 선택을 첫 인자로 전달한 뒤 같은 선택을 반환합니다.
- 선택은 당시 구성원을 유지합니다. `sort(compare)`는 새 선택을 반환하고 부모의 순서를 바꿉니다. `order()`는 선택 순서를 부모에 반영합니다. 부분 조인과 `remove()`는 선택하지 않은 형제를 보존합니다.

- `select(fn)`과 `selectChild(test)`는 위치를 유지하며 하나씩 고르고 원래 대상의 datum을 선택한 객체에 전달합니다. `selectChildren(test)`는 조건을 만족하는 자식들을 각자의 datum과 함께 선택합니다. 두 자식 선택 함수의 조건은 자식 객체, 위치, 형제 목록을 받습니다.
- `append(create)`는 부모에 자식을 추가합니다. enter에서 호출하면 다음 유지 대상 앞에 삽입합니다. `insert(create, before)`는 before가 고른 대상 앞에, 지정하지 않으면 뒤에 넣습니다. `raise()`와 `lower()`는 각각 맨 뒤와 맨 앞으로 이동합니다. `clone(deep)`을 쓰려면 대상이 `cloneNode(deep)`을 구현해야 합니다.
- `selection()`은 같은 선택을 반환합니다. `merge(other)`는 왼쪽 그룹의 빈 자리를 오른쪽의 같은 위치에서 채웁니다. 필터링으로 위치가 바뀌면 병합 결과도 달라집니다.

## 데이터와 조인

- `data(rows, key?)`는 배열형 객체, TypedArray, iterable 또는 부모마다 입력을 반환하는 함수를 받습니다. 공급 함수의 `this`는 부모이며 인자는 부모 datum, 그룹 번호, 부모 목록입니다. 일회성 제너레이터는 부모마다 새로 만드세요.
- 기본은 위치 대응입니다. 키 함수는 먼저 기존 대상에서, 이어서 새 입력에서 호출됩니다. 기존 대상에서는 `this`가 대상이고 세 번째 인자가 대상 그룹입니다. 새 입력에서는 각각 부모와 입력 목록입니다. 문자열로 바꾼 키가 같으면 첫 쌍만 연결합니다.
- `const update = rows.data(input, key)`에서 반환값이 유지 대상의 선택입니다. `update.enter()`는 생성 후보, `update.exit()`는 이탈 대상을 선택합니다. 유지 대상의 datum은 바인딩할 때 교체됩니다.
- `join(enter, update, exit)`은 빈 집합도 포함해 지정한 함수를 각각 한 번씩 순서대로 호출합니다. enter와 update가 반환한 선택을 그룹의 같은 위치에서 병합하고 순서를 반영합니다. 겹치면 enter가 우선합니다. update를 생략하면 유지 대상을 그대로 사용합니다.
- exit를 생략하면 이탈 대상을 모두 제거합니다. 지정하면 `exit => exit.filter(test).remove()`처럼 제거 대상을 직접 고릅니다. 남겨 둔 이탈 대상은 조인 결과에서 빠지고 부모에서는 다시 선택됩니다. 보관한 선택은 같은 객체를 가리키므로 뒤늦게 제거하기 전에 대상이 다시 쓰이는지 확인하세요.
- 생성 함수가 두 번째 항목에서 예외를 던지면 첫 번째로 추가한 대상은 남습니다. 실패한 연산을 재시도할 때는 부모에서 현재 대상을 다시 선택합니다.

## 발행과 화면

소유 Model이 `publish(document)`를 호출할 때마다 [useSnapshot](./useSnapshot.md)은 새 문서 참조를 전달합니다. `document.selection`은 현재 루트를 순회하는 동일한 객체입니다. 각 대상의 `__data__`와 `document.children(node)`를 읽을 수 있습니다. `parent(node)`는 부모를 찾고 `values()`와 `size`는 모든 깊이의 대상 순회와 개수 확인에 사용합니다. 일반 객체로 문서를 감싸면 이 발행 처리는 적용되지 않습니다.

변경만으로는 알림이 없습니다. 이전에 받은 문서도 같은 대상을 공유하므로 다른 렌더에서 변경을 먼저 볼 수 있습니다. 과거 시점의 값이 필요하면 별도로 보관하세요. memo 자식에는 변경된 원시값이나 새 외곽도 전달합니다.
