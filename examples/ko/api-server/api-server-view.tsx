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
        resolve({ status: 500, body: { error: { code: "INTERNAL", message: "요청을 처리하지 못했습니다" } } });
      }
    }
  });
}

export function ApiServerView({ gateway }: {
  readonly gateway: TypedModelRef<GatewayPort>;
}) {
  const [email, setEmail] = useState("kim@example.com");
  const [name, setName] = useState("김");
  const [password, setPassword] = useState("password123");
  const [token, setToken] = useState("");
  const [logs, setLogs] = useState<readonly LogEntry[]>([]);

  const record = (method: string, status: number, body: unknown) => {
    setLogs((prev) => [...prev, { method, status, body: JSON.stringify(body) }]);
  };

  return (
    <section>
      <p>
        세션 토큰: <code data-token>{token === "" ? "(없음)" : token}</code>
      </p>
      <fieldset>
        <legend>요청 본문</legend>
        <label>
          이메일 <input aria-label="이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          이름 <input aria-label="이름" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          비밀번호 <input aria-label="비밀번호" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      </fieldset>
      <fieldset>
        <legend>Gateway Signal 요청</legend>
        <button
          type="button"
          onClick={() => {
            void invokeGateway(gateway.register, { email, name, password }).then((res) => {
              record("POST /users", res.status === 200 ? 201 : res.status, res.body);
            });
          }}
        >
          회원 가입 (POST /users)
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
          로그인 (POST /sessions)
        </button>
        <button
          type="button"
          onClick={() => {
            void invokeGateway(gateway.me, { token: token === "" ? undefined : token }).then((res) => {
              record("GET /me", res.status, res.body);
            });
          }}
        >
          내 정보 (GET /me)
        </button>
        <button type="button" onClick={() => setToken("")}>
          토큰 비우기
        </button>
      </fieldset>
      <h3>응답 기록</h3>
      <ol aria-label="응답 기록">
        {logs.map((entry, index) => (
          <li key={index} data-status={entry.status}>
            <strong>{entry.method}</strong> -&gt; {entry.status} <code>{entry.body}</code>
          </li>
        ))}
      </ol>
    </section>
  );
}
