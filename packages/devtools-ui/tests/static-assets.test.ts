import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDevToolsUiServer, type DevToolsUiServer } from "../src/server/index.js";

function rawGet(baseUrl: string, rawPath: string): Promise<{ readonly status: number; readonly body: string }> {
  const url = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path: rawPath, method: "GET" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("static client assets", () => {
  let workDir = "";
  let server: DevToolsUiServer;
  let httpUrl = "";

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "behavon-devtools-static-"));
    const clientDir = path.join(workDir, "client");
    mkdirSync(path.join(clientDir, "assets"), { recursive: true });
    writeFileSync(path.join(clientDir, "index.html"), "<!doctype html><title>client index</title>");
    writeFileSync(path.join(clientDir, "assets", "app.js"), "export const app = 1;");
    mkdirSync(path.join(workDir, "client-secret"));
    writeFileSync(path.join(workDir, "client-secret", "secret.txt"), "sibling secret");
    writeFileSync(path.join(workDir, "outside.txt"), "parent secret");

    server = createDevToolsUiServer({ port: 0, clientDistDir: clientDir });
    ({ httpUrl } = await server.start());
  });

  afterAll(async () => {
    await server.stop();
    rmSync(workDir, { recursive: true, force: true });
  });

  it("serves files inside the client root", async () => {
    const index = await rawGet(httpUrl, "/");
    expect(index.status).toBe(200);
    expect(index.body).toContain("client index");

    const asset = await rawGet(httpUrl, "/assets/app.js");
    expect(asset.status).toBe(200);
    expect(asset.body).toContain("export const app");
  });

  it("refuses a sibling folder whose name starts with the client root's name", async () => {
    const res = await rawGet(httpUrl, "/..%2Fclient-secret%2Fsecret.txt");
    expect(res.status).toBe(403);
    expect(res.body).not.toContain("sibling secret");
  });

  it("refuses an encoded climb out of the client root", async () => {
    const res = await rawGet(httpUrl, "/%2e%2e%2foutside.txt");
    expect(res.status).toBe(403);
    expect(res.body).not.toContain("parent secret");
  });

  it("falls back to index.html for a directory inside the root", async () => {
    const res = await rawGet(httpUrl, "/assets");
    expect(res.status).toBe(200);
    expect(res.body).toContain("client index");
  });
});
