# Lint setup

The Hook rules are checked with ESLint, using React's official `rules-of-hooks` together with five Behavon rules.

| Rule | What it checks |
| --- | --- |
| `react-hooks/rules-of-hooks` | Hooks are not called inside conditions, loops, or nested functions |
| `behavon-hooks/canonical-api` | Hooks are called directly, as in `Behavon.useState(...)`, and their results are kept in variables. A default or namespace import is named `Behavon`, and a renamed Hook import matches `/^use[A-Z0-9]/`. Hooks inside `try`/`catch`/`finally` and Hook calls nested directly as arguments to another Behavon Hook are also rejected. A member call counts as a Hook call when it is `Behavon.useX(...)` or a `use` member of an identifier that starts with an uppercase letter (`Hooks.useThing()`). A custom Hook call wrapped in `as` or `!` (`(useThing as F)()`, `Hooks.useThing!()`) counts as the same call |
| `behavon-hooks/evaluation-purity` | A Model body does no outside work (`publish`, Signal calls, a machine controller's commands and `get()`, and so on). Call transaction operations from managed callbacks and keep `run` and `atomic` bodies synchronous. Selection edits such as `document.selectAll().data(rows)` are also reported; `createDocument()` and reads such as `selectAll().nodes()` are not. |
| `behavon-hooks/atomic-body-return` | Warns when an inline `transaction.atomic` body can finish without a value or explicitly returns `undefined` or `void`. Only `true` commits. The rule skips named bodies and does not check return types. |
| `behavon-hooks/exhaustive-deps` | The dependency arrays of `useMemo`, `useCallback`, and `useEffect` are complete |
| `behavon-hooks/static-model-definition` | The definitions passed to `createModel` and `createPort` are at module top level, and `createResource`, `createRules`, and `createMachine` are called directly at module top level. A `createModel` call that instantiates a static Model may be inside a function. A definition inside a module-level loop or conditional branch, or in a class instance field, does not count as top level. `behavon` is not loaded with `require` or `import X = require`. Also checks inline Port declarations, reserved member names, Model/Port descriptor consistency, and Port type preservation |

Hook calls inside an anonymous function are not checked by `rules-of-hooks`, so give Models and custom Hooks a name.

## Setup

Import the plugin from `behavon/eslint`. The rules match the version of Behavon you installed.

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

## Hook name list

`behavonPublicHookNames` is a read-only array (`readonly string[]`) with the name of every `use*` Hook that `behavon` exports. Use it when you write a tool that has to enumerate Behavon Hooks, such as your own lint rule or a code transform. The setup above does not need it.

```js
import { behavonPublicHookNames } from "behavon/eslint"

const hookNames = new Set(behavonPublicHookNames)
hookNames.has("useState") // true
hookNames.has("createModel") // false
```

The list does not contain non-Hook APIs such as `createModel`, or your custom Hooks. It is also not the list of registered ESLint rules. Get the rule names (`canonical-api` and the other four) from `Object.keys(behavonHooksPlugin.rules)`.
