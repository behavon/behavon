# Lint 설정

Hook 규칙은 ESLint로 검사합니다. React 공식 `rules-of-hooks`와 Behavon 규칙 다섯 가지를 함께 씁니다.

| 규칙 | 검사하는 것 |
| --- | --- |
| `react-hooks/rules-of-hooks` | Hook을 조건문·반복문·중첩 함수 안에서 호출하지 않습니다. |
| `behavon-hooks/canonical-api` | `Behavon.useState(...)`처럼 직접 호출하고, Hook 결과는 변수에 담아 씁니다. default·namespace import 이름은 `Behavon`, 이름을 바꿔 가져온 Hook은 `use` 뒤에 대문자나 숫자가 이어지는 이름(`/^use[A-Z0-9]/`)을 씁니다. `try`/`catch`/`finally` 블록 안의 Hook 호출과 다른 Behavon Hook 인수로 Hook 호출을 중첩하는 것도 금지합니다. 멤버 호출은 `Behavon.useX(...)`와, 대문자로 시작하는 식별자의 `use` 멤버(`Hooks.useThing()`)를 Hook 호출로 봅니다. 사용자 Hook 호출은 `as`·`!`로 감싼 형태(`(useThing as F)()`, `Hooks.useThing!()`)도 같은 호출로 봅니다 |
| `behavon-hooks/evaluation-purity` | Model 본문에서 외부 작업(`publish`, Signal 호출, 머신 controller의 명령과 `get()` 등)을 하지 않습니다. `transaction.atomic` 호출도 포함하며 `run`과 `atomic`의 본문은 동기 함수여야 합니다. `document.selectAll().data(rows)` 같은 Selection 편집도 보고합니다. `createDocument()`와 `selectAll().nodes()` 같은 읽기는 보고하지 않습니다. |
| `behavon-hooks/atomic-body-return` | `transaction.atomic`에 직접 전달한 함수가 값 없이 끝나거나 `undefined` 또는 `void`를 반환하면 경고합니다. `true`를 반환해야 확정됩니다. 이름으로 전달한 함수와 반환값의 타입은 검사하지 않습니다. |
| `behavon-hooks/exhaustive-deps` | `useMemo`·`useCallback`·`useEffect`의 dependency 배열이 빠짐없는지 검사합니다. |
| `behavon-hooks/static-model-definition` | `createModel`·`createPort`에 넘기는 정의를 모듈 최상위에 두고, `createResource`·`createRules`·`createMachine`을 모듈 최상위에서 직접 호출합니다. 정적 Model의 인스턴스를 만드는 `createModel` 호출은 함수 안에서도 가능합니다. 모듈 수준이라도 반복문·조건 분기 안이나 클래스 인스턴스 필드에 둔 정의는 최상위로 보지 않습니다. `behavon`을 `require`·`import X = require`로 불러오지 않습니다. Port 선언의 인라인 형식, 예약어 금지, Model과 Port descriptor 일치 및 타입 보존도 함께 검사합니다. |

이름 없는 함수 안의 Hook 호출은 `rules-of-hooks`의 검사를 받지 않으므로 Model과 custom Hook에는 이름을 붙입니다.

## 설정

플러그인은 `behavon/eslint`에서 import합니다. 설치한 Behavon과 같은 버전의 규칙이 쓰입니다.

```sh
npm install --save-dev eslint@9.39.5 eslint-plugin-react-hooks@7.1.1 \
  @babel/core@7.29.7 @babel/eslint-parser@7.29.9 @babel/preset-typescript@7.29.7
```

```js
// eslint.config.js
import babelParser from "@babel/eslint-parser"
import reactHooks from "eslint-plugin-react-hooks"
import { behavonHooksPlugin } from "behavon/eslint"

const behavonHooks = (files, isTSX) => ({
  files,
  languageOptions: {
    parser: babelParser,
    parserOptions: {
      requireConfigFile: false,
      babelOptions: {
        babelrc: false,
        configFile: false,
        presets: [["@babel/preset-typescript", { allExtensions: true, isTSX }]],
      },
    },
  },
  plugins: {
    "react-hooks": reactHooks,
    "behavon-hooks": behavonHooksPlugin,
  },
  rules: {
    "react-hooks/rules-of-hooks": "error",
    "behavon-hooks/canonical-api": "error",
    "behavon-hooks/evaluation-purity": "error",
    "behavon-hooks/atomic-body-return": "warn",
    "behavon-hooks/exhaustive-deps": "error",
    "behavon-hooks/static-model-definition": "error",
  },
})

export default [
  behavonHooks(["src/**/*.ts"], false),
  behavonHooks(["src/**/*.tsx"], true),
]
```

## Hook 이름 목록

`behavonPublicHookNames`는 `behavon`이 export하는 `use*` Hook의 이름을 모두 담은 읽기 전용 배열(`readonly string[]`)입니다. 자체 lint 규칙이나 코드 변환 도구처럼 Behavon Hook 이름을 열거해야 하는 도구를 만들 때 씁니다. 위 설정에는 필요하지 않습니다.

```js
import { behavonPublicHookNames } from "behavon/eslint"

const hookNames = new Set(behavonPublicHookNames)
hookNames.has("useState") // true
hookNames.has("createModel") // false
```

이 목록에는 `createModel` 같은 Hook이 아닌 API와 사용자가 만든 Hook이 없습니다. 등록된 ESLint 규칙의 목록도 아닙니다. 규칙 이름(`canonical-api` 등 다섯 가지)은 `Object.keys(behavonHooksPlugin.rules)`로 얻습니다.
