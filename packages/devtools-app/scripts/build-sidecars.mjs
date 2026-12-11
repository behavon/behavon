import { execFileSync } from "node:child_process";
import { copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { build as esbuild } from "esbuild";
import { sidecarEsbuildOptions } from "./sidecar-esbuild-options.mjs";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const buildWorkDir = path.join(appDir, ".build-sidecars");
const binariesDir = path.join(appDir, "src-tauri", "binaries");
const embeddedDir = path.join(appDir, "src-tauri", "embedded");
const iconsDir = path.join(appDir, "src-tauri", "icons");
const postjectBin = path.join(appDir, "node_modules", "postject", "dist", "cli.js");

function detectTargetTriple() {
  const output = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
  const match = output.match(/^host:\s*(\S+)/m);
  if (!match) {
    throw new Error(`Could not detect Rust host target triple from:\n${output}`);
  }
  return match[1];
}

function ensureIconPng() {
  mkdirSync(iconsDir, { recursive: true });
  const iconPath = path.join(iconsDir, "icon.png");
  const icoPath = path.join(iconsDir, "icon.ico");
  let png;
  if (existsSync(iconPath)) {
    png = readFileSync(iconPath);
  } else {
    // Generate a valid 32x32 RGBA PNG (Behavon blue square) using Node's built-in zlib.
    const width = 32;
    const height = 32;
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y += 1) {
      const rowStart = y * (width * 4 + 1);
      raw[rowStart] = 0; // filter type 0
      for (let x = 0; x < width; x += 1) {
        const px = rowStart + 1 + x * 4;
        const border = x < 3 || x >= width - 3 || y < 3 || y >= height - 3;
        raw[px] = border ? 0x1f : 0x2f;
        raw[px + 1] = border ? 0x29 : 0x81;
        raw[px + 2] = border ? 0x37 : 0xf7;
        raw[px + 3] = 0xff;
      }
    }
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
    const crc32 = (buf) => {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i += 1) {
        c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const typeBuf = Buffer.from(type, "ascii");
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
      return Buffer.concat([len, typeBuf, data, crcBuf]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    png = Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
    writeFileSync(iconPath, png);
  }

  if (!existsSync(icoPath)) {
    // Wrap the 32x32 PNG in a standard ICO container (6-byte header + 16-byte entry + PNG payload).
    const header = Buffer.alloc(22);
    header.writeUInt16LE(0, 0); // reserved
    header.writeUInt16LE(1, 2); // type: ICO
    header.writeUInt16LE(1, 4); // count: 1 image
    header[6] = 32; // width
    header[7] = 32; // height
    header[8] = 0; // color palette
    header[9] = 0; // reserved
    header.writeUInt16LE(1, 10); // color planes
    header.writeUInt16LE(32, 12); // bits per pixel
    header.writeUInt32LE(png.length, 14); // image size
    header.writeUInt32LE(22, 18); // offset to PNG payload
    writeFileSync(icoPath, Buffer.concat([header, png]));
  }
}

async function buildSeaSidecar({ name, entry, targetTriple }) {
  const cjsOut = path.join(buildWorkDir, `${name}.cjs`);
  const blobOut = path.join(buildWorkDir, `${name}.blob`);
  const configOut = path.join(buildWorkDir, `${name}.sea-config.json`);
  const ext = process.platform === "win32" ? ".exe" : "";
  const finalBin = path.join(binariesDir, `${name}-${targetTriple}${ext}`);

  await esbuild(sidecarEsbuildOptions({ entry, outfile: cjsOut }));

  writeFileSync(
    configOut,
    JSON.stringify(
      {
        main: cjsOut,
        output: blobOut,
        disableExperimentalSEAWarning: true,
      },
      null,
      2,
    ),
  );

  execFileSync(process.execPath, ["--experimental-sea-config", configOut], {
    cwd: appDir,
    stdio: "inherit",
  });

  copyFileSync(process.execPath, finalBin);
  if (process.platform !== "win32") {
    chmodSync(finalBin, 0o755);
  }
  if (process.platform === "darwin") {
    execFileSync("codesign", ["--remove-signature", finalBin], { stdio: "inherit" });
  }

  const postjectArgs = [
    postjectBin,
    finalBin,
    "NODE_SEA_BLOB",
    blobOut,
    "--sentinel-fuse",
    "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  ];
  if (process.platform === "darwin") {
    postjectArgs.push("--macho-segment-name", "NODE_SEA");
  } else if (process.platform === "win32") {
    postjectArgs.push("--overwrite");
  }
  execFileSync(process.execPath, postjectArgs, {
    cwd: appDir,
    stdio: "inherit",
  });

  if (process.platform === "darwin") {
    execFileSync("codesign", ["--sign", "-", finalBin], { stdio: "inherit" });
  }
  console.log(`Built SEA sidecar: ${finalBin}`);
  return { finalBin, ext };
}

const rustByteArray = (buf) => `[${[...buf].join(", ")}]`;

/**
 * Encrypts one built SEA binary with AES-256-GCM into `src-tauri/embedded/<slug>.bin`
 * (`nonce(12) || ciphertext || tag(16)`) and returns the Rust manifest fields the release build
 * embeds. The key is shared across sidecars for this build; each gets a fresh random nonce.
 */
function embedEncryptedSidecar({ slug, finalBin, ext, key }) {
  const plain = readFileSync(finalBin);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([nonce, ciphertext, tag]);
  const sha256 = createHash("sha256").update(plain).digest();

  const binPath = path.join(embeddedDir, `${slug}.bin`);
  writeFileSync(binPath, blob);
  return { slug, ext, sha256 };
}

mkdirSync(buildWorkDir, { recursive: true });
mkdirSync(binariesDir, { recursive: true });
mkdirSync(embeddedDir, { recursive: true });
ensureIconPng();

const targetTriple = detectTargetTriple();

const ui = await buildSeaSidecar({
  name: "behavon-devtools-ui-sidecar",
  entry: path.resolve(appDir, "../devtools-ui/src/server/cli.ts"),
  targetTriple,
});

const mcp = await buildSeaSidecar({
  name: "behavon-devtools-mcp-sidecar",
  entry: path.resolve(appDir, "../devtools-mcp/src/cli.ts"),
  targetTriple,
});

// Produce the encrypted, embedded copies the release (single-exe) build bundles. The debug build
// ignores these: it runs a sidecar binary next to its own executable if there is one, otherwise the
// package's dist CLI with `node`, otherwise the bare sidecar name from PATH. It never looks in
// src-tauri/binaries.
const key = randomBytes(32);
const mask = randomBytes(32);
const obfKey = Buffer.from(key.map((b, i) => b ^ mask[i]));

const uiEmbed = embedEncryptedSidecar({ slug: "ui-sidecar", finalBin: ui.finalBin, ext: ui.ext, key });
const mcpEmbed = embedEncryptedSidecar({ slug: "mcp-sidecar", finalBin: mcp.finalBin, ext: mcp.ext, key });

const manifest = `// @generated by scripts/build-sidecars.mjs — do not edit.
// AES-256-GCM key, obfuscated as OBF_KEY = key XOR OBF_MASK, recombined at runtime.
pub const OBF_MASK: [u8; 32] = ${rustByteArray(mask)};
pub const OBF_KEY: [u8; 32] = ${rustByteArray(obfKey)};

pub const UI_EXT: &str = ${JSON.stringify(uiEmbed.ext)};
pub const UI_SHA256: [u8; 32] = ${rustByteArray(uiEmbed.sha256)};
pub static UI_CIPHER: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/embedded/ui-sidecar.bin"));

pub const MCP_EXT: &str = ${JSON.stringify(mcpEmbed.ext)};
pub const MCP_SHA256: [u8; 32] = ${rustByteArray(mcpEmbed.sha256)};
pub static MCP_CIPHER: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/embedded/mcp-sidecar.bin"));
`;
writeFileSync(path.join(embeddedDir, "manifest.rs"), manifest);
console.log(`Wrote embedded manifest and encrypted sidecars to ${embeddedDir}`);
