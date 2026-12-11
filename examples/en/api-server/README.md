# Headless HTTP member API server

An HTTP server that handles sign-up, sign-in, and reading your own profile. It uses only Node's built-in `node:http`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `api-server` · **Tier**: Showcase · Domain theme · **Topic**: Servers and workflow automation · **Environment**: Browser simulation (Node runtime source included)
- **When to read**: When building a headless Node.js HTTP gateway, auth service, and user store as Models with ordered shutdown
- **Keywords**: `#Server & backend` `#Model assembly & wiring` `#Architecture & benchmarks`
<!-- catalog-meta:end -->

1. **Purpose** — Turns HTTP requests into request objects (input, reply, reject) routed from Gateway Signals to UserService Slots.
2. **APIs used** — `createPort`, `useSignal`, `useSlot`, `usePort`, `useConnect`, `createModel`
3. **Prerequisites** — [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/), [Basic: Ports & selective Snapshots (createPort · useSnapshot)](../basic-port-snapshot/)
4. **Run and observe** — Click 'My profile (GET /me)' before signing in to see a 401 UNAUTHORIZED response. Click 'Sign up (POST /users)' and then 'Sign in (POST /sessions)' to receive a session token. Click 'My profile (GET /me)' again to receive 200 with the registered member profile.
5. **Try changing** — Challenge: Add a sign-out (`DELETE /sessions`) Signal/Slot pair across Gateway, Routes, and UserService so `GET /me` returns 401 after signing out.
6. **Related examples** — [Concurrent multi-supplier quote aggregation](../quote-request/), [Live-compiled order approval workflow](../reflective-workflow/), [Role-Oriented (ROP) dynamic bank context](../role-oriented-bank/)

## What it shows

- Turning an HTTP request into a request object (`input`, `reply`, `reject`), sending it through an exposed Signal (`Gateway`), and letting the connected service Slot (`UserService`) answer
- A Signal returns no value, so the answer comes through the request object's `reply` or `reject`. Only the first answer is used; later ones are dropped.
- Connecting each Signal to exactly one service Slot (`Routes`), so one side answers each request
- Error isolation: an error thrown by a Slot comes back to the HTTP adapter that called the Signal, so only that request ends with 500 and the server keeps running. If nobody answers, 503.
- Shutdown order: stop the HTTP server from taking new requests, wait for the requests in progress, then release `Routes` → `Gateway` → `UserService` → the store

## API

| Method | Path | Auth | Input | Success |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | none | none | `200` |
| `POST` | `/users` | none | `email`, `password` (8 or more characters), `name` | `201`, the user |
| `POST` | `/sessions` | none | `email`, `password` | `200`, a `token` and the user |
| `GET` | `/me` | `Authorization: Bearer <token>` | none | `200`, the user |

Failures are `{ error: { code, message } }`: invalid input `400`, authentication failure `401`, an already registered email `409`, a processing error `500`, a response timeout `503`. A wrong password and an unknown email get the same response.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Headless HTTP member API server' in the demo app (`npm run demo:en`) and try the following.

1. Click 'My profile (GET /me)' before signing in to see a 401 UNAUTHORIZED response.
2. Click 'Sign up (POST /users)' and then 'Sign in (POST /sessions)' to receive a session token.
3. Click 'My profile (GET /me)' again to receive 200 with the registered member profile.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [contracts.ts](./contracts.ts) | The request object (`ApiRequest`), failure (`ApiFailure`), user types, and `GatewayPort`. |
| [application.ts](./application.ts) | The `Gateway` and `Routes` Models and the assembly function `createApplication`. |
| [user-service.ts](./user-service.ts) | The `UserService` Model. The sign-up, sign-in, and profile Slots. |
| [user-store.ts](./user-store.ts) | An in-memory store. A real server would put a DB here. |
| [security.ts](./security.ts) | PBKDF2-SHA-256 (Web Crypto) password hashing and token generation. |
| [http.ts](./http.ts) | The handler that turns HTTP requests into Signal calls. |
| [server.ts](./server.ts) | `startServer`: starting the server and shutting down in order. |
| [application.test.ts](./application.test.ts) | Checks sign-up, sign-in, and profile reads through Signals without HTTP, duplicates, invalid input, and authentication. Also checks one answer per request. |
| [server.test.ts](./server.test.ts) | Checks the flow and status codes over real HTTP, 500 for a Slot error, 503 for a timeout, first answer wins, and shutting down after the requests in progress finish. |

## Note

- Error isolation happens on the side that calls the Signal (the HTTP adapter).
- If the response times out before async work (PBKDF2-SHA-256 hashing) finishes, the work keeps going and its late answer is dropped. A save that already started is not undone.
- This is an example. Session expiry, sign-out, rate limiting, TLS, and so on are not covered.

## Usage

```ts
const server = await startServer({ port: 3000 })
// send requests to server.url
await server.stop() // releases the Models and the store after the requests in progress finish
```
