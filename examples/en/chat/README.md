# Live chat & WebSocket lifecycle

Joins a chat room over a WebSocket and exchanges messages. When the connection drops, it shows the reason and lets you reconnect.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `chat` · **Tier**: Integrated · Small flow · **Topic**: Async work and resource lifetime · **Environment**: Browser simulation (Node runtime source included)
- **When to read**: When managing WebSocket connect/disconnect lifecycles, server drop detection ('lost'), and reconnection
- **Keywords**: `#Async, network & resources` `#Server & backend` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Opens and closes a WebSocket connection with useResource, exchanges messages, reports drop reasons, and reconnects.
2. **APIs used** — `createResource`, `useResource`, `useEffect`, `useState`
3. **Prerequisites** — [Basic: Resource open, graceful close & abort (useResource)](../basic-resource/), [Basic: Effect setup & cleanup order (useEffect)](../basic-effect/)
4. **Run and observe** — Wait 0.1 seconds after opening until the status says 'Connected' and the welcome message arrives. Type a message and click Send to append it under your name. Send '/drop' to simulate an unexpected server disconnect (1006), then click 'Reconnect' to join again.
5. **Try changing** — Send '/drop' in the demo to simulate an unexpected server disconnect (closedBy: 'lost'), reconnect, and try adding an automatic reconnect policy.
6. **Related examples** — [Basic: Resource open, graceful close & abort (useResource)](../basic-resource/), [Database session & in-flight query drain](../db-session/), [Team board](../team-board/)

## What it shows

- Defining the WebSocket with [`createResource`](../../../docs/en/api/useResource.md)
  - `open`: a Promise that ends when the connection opens. If cancelled while connecting, it closes the socket.
  - When the server drops the connection after it opened, `terminated(reason)` → the snapshot's `closedBy` becomes `"lost"`
  - `close` waits for the socket to close, and `abort` closes it right away.
  - The actions `send` and `listen`. `listen` attaches a message listener and returns a function that removes it.
- Showing the connection state from the snapshot of [`useResource`](../../../docs/en/api/useResource.md)
- Calling `listen` in [`useEffect`](../../../docs/en/api/useEffect.md) only while connected, and removing it in the cleanup function
- When the Model is terminated, the socket is closed, even while connecting.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Live chat & WebSocket lifecycle' in the demo app (`npm run demo:en`) and try the following.

1. Wait 0.1 seconds after opening until the status says 'Connected' and the welcome message arrives.
2. Type a message and click Send to append it under your name.
3. Send '/drop' to simulate an unexpected server disconnect (1006), then click 'Reconnect' to join again.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [chat-socket.ts](./chat-socket.ts) | The `ChatSocket` Resource. |
| [chat.ts](./chat.ts) | The `Chat` Model. Its input is the address to join and the name attached to sent messages. |
| [chat-view.tsx](./chat-view.tsx) | Connection state, message list, input, and the leave and reconnect buttons. |
| [fake-web-socket.ts](./fake-web-socket.ts) | A WebSocket stand-in whose server side (accept, message, drop) the tests trigger. |
| [chat.test.ts](./chat.test.ts) | Checks connecting, receiving, sending, leaving and reconnecting, dropping, failing to connect, and termination. |
| [chat-view.test.tsx](./chat-view.test.tsx) | Checks connecting, receiving, sending, and the dropped state on screen. |

## Usage

```tsx
const chat = Behavon.createModel(Chat, { url: "wss://chat.example/room", name: "Kim" })
root.render(<ChatView chat={chat} />)
// after unmounting the screen
chat.dispose()
```
