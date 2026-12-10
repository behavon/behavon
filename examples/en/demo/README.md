# Demo app

Pick any of the cases above in one React app.

## Running

```sh
# build behavon first, from the repository root
npm run build

cd examples
npm install
npm run demo:en
```

You can open a case directly with its id in the address bar, such as `#counter`.

## What it shows

- Switching cases in one React root. Start over creates a new Model and screen for the same case.
- A guide above the screen of each case: what it is, things to try, and why it works this way
- Unmounting the screen before cleaning up the Model: create the next case's Model, switch the screen with `flushSync`, confirm the previous screen is unmounted, then `dispose()` the previous Model
- Outside services are browser fakes (`browser-services.ts`). They answer after a while and stop right away when the cancellation signal (`AbortSignal`) turns on.

## Cases

Pick a case and a guide appears above its screen: what the case is, things to try, and why it works this way (a line of its source and what it does). Follow the things to try in the order they are written. Start over opens the current case again from its initial state.

- Counter
- Todo list
- Team board
- Search
- Upload queue
- DB session
- Quote request
- Bank transfer
- Library circulation
- Market simulation
- Traffic light
- Turnstile
- Vending machine
- Elevator
- Media player
- Reflective order
- Boolean simplifier
- Peano arithmetic
- Lambda calculus
- Forward chaining
- Linear logic kitchen
- Grid rollup
- Grid events

[chat](../chat/) needs a real WebSocket server and [api-server](../api-server/) is a Node server, so they are not included.

## Files

| File | Role |
| --- | --- |
| [cases.tsx](./cases.tsx) | The case list. The guide of each case (`guide`) and how it creates and cleans up its Models and screen. |
| [demo-guide.tsx](./demo-guide.tsx) | `DemoGuideView`: the React component that shows the guide of a case. |
| [demo-host.tsx](./demo-host.tsx) | `createDemoHost`: showing the guide and the screen in one React root, and the order of switching and cleaning up cases. |
| [browser-services.ts](./browser-services.ts) | Browser fakes for the search, upload, DB, and quote services. |
| [main.tsx](./main.tsx), [index.html](./index.html) | The case selector, the Start over button, and the `#id` in the address. |
| [vite.config.ts](./vite.config.ts) | The configuration of `npm run demo:en`. |
| [demo-host.test.tsx](./demo-host.test.tsx) | Checks cleaning up the Model after the screen is unmounted, restarting the same case, an unknown id, opening and closing every case without errors, that the guide is shown above the screen, that the code a guide quotes is in the sources of its case, and that the guides have the same shape in both languages. |
| [guide-steps.test.tsx](./guide-steps.test.tsx) | Follows the things to try of a guide on the demo case, in the order they are written: all of them for the ten cases from the counter to the market simulation, and for the machine cases the items their own screen tests do not cover (calling the same floor twice in the elevator, the demo inputs of the Peano and Boolean cases, and the last item of the kitchen). |
| [main.test.tsx](./main.test.tsx) | Loads `index.html` and `main.tsx` into jsdom and checks the case list, the `#id` in the address, Start over, and that "Why it works this way" is folded. How the CSS looks is not checked. |
| [browser-services.test.ts](./browser-services.test.ts) | Checks the answers and cancellation of the fake services. |
