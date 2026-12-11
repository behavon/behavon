import { useState } from "react";
import type { TypedModelRef } from "behavon";
import type { ApiFailure, ApiRequest, GatewayPort, LoginResult } from "./contracts";

interface LogEntry {
  readonly method: string;
  readonly status: number;
  readonly body: string;
}

function invokeGateway<Input, Output>(
  send: (request: ApiRequest<Input, Output>) => void,
  input: Input,
): Promise<{ readonly status: number; readonly body: unknown }> {
  return new Promise((resolve) => {
    let settled = false;
    try {
      send({
        input,
        reply(output) {
          if (settled) return;
          settled = true;
          resolve({ status: 200, body: output });
        },
        reject(failure: ApiFailure) {
          if (settled) return;
          settled = true;
          resolve({ status: failure.status, body: { error: { code: failure.code, message: failure.message } } });
        },
      });
    } catch {
      if (!settled) {
        settled = true;
        resolve({ status: 500, body: { error: { code: "INTERNAL", message: "Could not process the request" } } });
      }
    }
  });
}

export function ApiServerView({ gateway }: {
  readonly gateway: TypedModelRef<GatewayPort>;
}) {
  const [email, setEmail] = useState("kim@example.com");
  const [name, setName] = useState("Kim");
  const [password, setPassword] = useState("password123");
  const [token, setToken] = useState("");
  const [logs, setLogs] = useState<readonly LogEntry[]>([]);

  const record = (method: string, status: number, body: unknown) => {
    setLogs((prev) => [...prev, { method, status, body: JSON.stringify(body) }]);
  };

  return (
    <section>
      <p>
        Session token: <code data-token>{token === "" ? "(none)" : token}</code>
      </p>
      <fieldset>
        <legend>Request body</legend>
        <label>
          Email <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Name <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Password <input aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      </fieldset>
      <fieldset>
        <legend>Gateway Signal requests</legend>
        <button
          type="button"
          onClick={() => {
            void invokeGateway(gateway.register, { email, name, password }).then((res) => {
              record("POST /users", res.status === 200 ? 201 : res.status, res.body);
            });
          }}
        >
          Sign up (POST /users)
        </button>
        <button
          type="button"
          onClick={() => {
            void invokeGateway(gateway.login, { email, password }).then((res) => {
              if (res.status === 200) {
                setToken((res.body as LoginResult).token);
              }
              record("POST /sessions", res.status, res.body);
            });
          }}
        >
          Sign in (POST /sessions)
        </button>
        <button
          type="button"
          onClick={() => {
            void invokeGateway(gateway.me, { token: token === "" ? undefined : token }).then((res) => {
              record("GET /me", res.status, res.body);
            });
          }}
        >
          My profile (GET /me)
        </button>
        <button type="button" onClick={() => setToken("")}>
          Clear token
        </button>
      </fieldset>
      <h3>Response log</h3>
      <ol aria-label="Response log">
        {logs.map((entry, index) => (
          <li key={index} data-status={entry.status}>
            <strong>{entry.method}</strong> -&gt; {entry.status} <code>{entry.body}</code>
          </li>
        ))}
      </ol>
    </section>
  );
}
