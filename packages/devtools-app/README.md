# Behavon DevTools App (`packages/devtools-app`)

English | [한국어](./README.ko.md)

Cross-platform (Windows, macOS, Linux) Tauri v2 desktop application that bundles the Behavon DevTools Inspector UI, a standalone Node 24 SEA UI sidecar server, and a standalone Node 24 SEA MCP server binary.

## Debug vs. release

The app runs the UI and MCP servers two different ways:

- **Debug (development)**: the UI and MCP servers run as **separate processes you start**, and the app attaches to them. `npm run dev:all` starts both `devtools-ui` and `devtools-mcp` and then `tauri dev`, wiring them together via `BEHAVON_DEVTOOLS_ATTACH_UI_URL`/`TOKEN` and `BEHAVON_DEVTOOLS_ATTACH_MCP_URL`/`TOKEN`. If those env vars are absent, the debug build falls back to spawning the local `devtools-ui` and `devtools-mcp` dev CLIs directly.
- **Release (single executable)**: both the UI and MCP sidecars are **bundled inside the app executable** (no sibling binaries). At startup the app decrypts them into a randomly named temp directory, runs both sidecars directly, shuts both down in parallel on exit, and deletes that temp directory.

### Release protection (basic)

The bundled sidecars are AES-256-GCM encrypted at build time (`scripts/build-sidecars.mjs`) and embedded with `include_bytes!`. At startup the app:

- decrypts them and verifies integrity (the GCM authentication tag **and** an explicit SHA-256 of the plaintext) — a tampered or truncated bundle refuses to run;
- extracts to a random temp directory with both servers bound to `127.0.0.1` behind independent tokens, and removes that directory on exit (a directory left by a run that ended abnormally is removed by the next run);
- ships minified sidecar JS with no source maps or legal comments.

This stops casual inspection, extraction, and tampering of the bundled server. It is **not** protection against a determined reverse engineer: because the binary is extracted to a temp directory to run, the decryption key must live inside the executable (XOR-obfuscated), so it can be recovered with a disassembler. That is the limit of what the extract-to-temp model allows.

## Features

- **Zero npm setup for end users**: Run the desktop app directly — the Behavon DevTools UI, local UI bridge sidecar, and local MCP Streamable HTTP sidecar are bundled inside.
- **Startup screen**: The window responds as soon as it opens. While the bundled servers start in the background it shows "Starting the local servers…" and disables Save in Settings; once they are up, the Inspector loads by itself.
- **Settings screen (`Settings` button in top bar)**:
  - **Source editor** selects VS Code, Cursor, Notepad++, Notepad, Visual Studio or Custom. In a live session, open a Hook at its call site or a Model at its first available Hook. Notepad and Visual Studio open the file only. Changing just the editor preserves sidecar connections; if a local server has stopped, only that server is started again.
  - **Web app project folder** is requested on first use. For a development server serving `/src/cart.ts`, pick the folder containing `src`. The app remembers it per origin. Remove the mapping in Settings to choose a different folder.
  - **Custom** takes an absolute executable path and a `{file}` argument. Quote paths containing spaces. Optional `{line}` and `{column}` start at 1. On Windows select the editor’s `.exe` directly. Paths that go through symbolic links or junctions work as entered. UNC paths and network drives are not supported.
  - **Independent Local UI & MCP Sidecars (`127.0.0.1`)**: Enable or disable the UI sidecar (default port `9229`, `uiToken`) and MCP Streamable HTTP sidecar (default port `9228`, `mcpToken`) independently with separate persistent tokens (at least 8 characters each, with individual `Regenerate` buttons). Legacy single-token `settings.json` files migrate automatically (`uiToken` inherits the previous token, `mcpToken` generates a fresh token). If `settings.json` cannot be read, parsed, or validated at startup, the file is left unchanged, the app starts with defaults that are not saved, and the error bar shows the file path and the reason; fix the file and restart the app (pressing Save in Settings writes the new settings to the file).
  - **Fixed MCP Client Config JSON (`http://127.0.0.1:9228/mcp`)**: Copies a stable Streamable HTTP MCP configuration (`type: "http"`, `url`, `Authorization: Bearer <mcpToken>`) instead of a temporary executable path, matching standalone `behavon-devtools-mcp`.
  - **Remote Peer (PQC v2) Tab**: Connect two DevTools nodes (`app ↔ app`, `standalone ↔ app`, `app ↔ standalone`) directly over `behavon-devtools-peer/v2` (`X25519 + ML-KEM-768 + scrypt PSK + ChaCha20-Poly1305`) over `ws://` without nginx/TLS certificates, or optionally over `wss://` behind a TLS reverse proxy. Configure UI Peer (default `9231`) and MCP Peer (default `9230`) independently with a 2-step **Role → Direction** selector (forward `B→A` or reverse `A→B`), 1-click counterpart CLI copy, live status badges, and dynamic `off ↔ on` switching via `POST /api/peer/config` without restarting local sidecars.
  - **Pairing**: In a listen direction, leave the peer token empty and press **Start Pairing** to get a one-time URI (256-bit secret, 5 minutes, one use); in a connect direction, paste such a URI and press **Pair**. Both sides show a six-digit code to compare, the issued 256-bit key fills the token field, and **Save** keeps it. **Forget Key** clears it. The settings file holding the keys is created with mode `0600` on Unix; Windows relies on the profile folder's default ACL.
  - **Copy buttons**: Each **Copy** button shows **Copied** or **Copy failed**, and a status line in the dialog says the same for assistive technology. While a copy is still running, further clicks are ignored. After a failure, click again to retry, or select the text shown next to the button and copy it by hand. The mark is withdrawn when the text changes (a regenerated token, a new pairing URI). The snippets and the pairing URI contain tokens or a one-time secret, so paste them only where they are meant to go.
  - **Keyboard**: Opening the dialog moves focus into it, **Escape** closes it the same way as the header **Close** (not while an IME composition is in progress), neither closes it while settings are being applied, and closing returns focus to the button that opened it.
  - **Block After Delayed Failures / Block After Permanent Failures**: defaults **3 / 1**, each an integer from **1 to 1,000,000**. Applies to bridge and peer connections for both UI and MCP. To unblock an IP, delete its line from `behavon-devtools/blocked-ips.txt` in the user config folder (shared across app profiles). See [Connection blocking and the connection log](../../docs/en/api/inspector.md#connection-blocking-and-the-connection-log).
  - **Multi-instance profile flag (`--profile <name>`)**: Pass `--profile <name>` (`[A-Za-z0-9_-]+`) to run multiple isolated instances side by side with separate `<app_config_dir>/profiles/<name>/settings.json` files and distinct window titles (`Behavon DevTools [<name>]`), enabling single-PC `app ↔ app` peer testing.
- **Cross-platform sidecar lifecycle**: Uses `--json-ready` and `--exit-on-stdin-eof` (plus `--no-static` for UI) so both sidecars shut down cleanly in parallel when the app exits on Windows, macOS, and Linux, and roll back atomically on port conflict (`EADDRINUSE`).
- **Workspace UX & Themes**: Supports **Dark / Light / System** themes across both the Inspector UI and `SettingsModal`, persisted workspace context, single-writer persistence of long-term execution distribution & leak-trend archives (`behavon-devtools/long-term-stats/` via the UI sidecar, readable in parallel by the MCP sidecar), `Ctrl+K` / `Cmd+K` Command Palette, and relative deep-link queries (`?tab=...`, since the local UI sidecar runs with `--no-static`).

## Development & Build

Prerequisites: Node.js >= 24, Rust toolchain (`rustc`/`cargo`), and OS WebView dependencies required by Tauri v2.

```sh
cd packages/devtools-app
npm install
npm run build:sidecars   # builds the SEA sidecars AND the encrypted embedded copies + manifest
npm test                 # typecheck + frontend build + Vitest (incl. UI & MCP SEA E2E smoke) + cargo test
npm run tauri:build      # produces the single-executable release (sidecars bundled inside)

# Debug: run UI & MCP servers separately and attach the app to them, in one command
npm --prefix ../devtools-ui run build
npm --prefix ../devtools-mcp run build
npm run dev:all
```

`build:sidecars` writes the plain SEA binaries to `src-tauri/binaries/` (used by the E2E smoke test) and the AES-256-GCM encrypted copies plus `src-tauri/embedded/manifest.rs` (embedded by the release build). Both directories are generated and git-ignored.

The default tests skip checks for missing sidecars. To require both binaries as Linux CI does, run this command from the repository root after building them. It uses the app’s Vitest configuration to exercise both UI and MCP.

```sh
BEHAVON_REQUIRE_SEA_SIDECARS=1 npm --prefix packages/devtools-app run test:frontend -- tests/sea-sidecar-smoke.test.ts
```

`cargo test` uses the debug profile, so it does not compile the release-only code that embeds the sidecars and the frontend. Check that code from the repository root in this order. `check:rust:release` needs the output of `build:frontend` and `build:sidecars` first and is not part of `npm test`.

```sh
npm --prefix packages/devtools-app run build:frontend
npm --prefix packages/devtools-app run build:sidecars
npm --prefix packages/devtools-app run check:rust:release
```

This only checks that the code compiles. It does not check sidecar decryption, app startup, or the GUI.

> **Note (unsigned binaries)**: Locally built unsigned executables may trigger Windows Defender SmartScreen or macOS Gatekeeper warnings until signed for release distribution.
