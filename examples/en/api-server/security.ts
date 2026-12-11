export async function hashPassword(password: string) {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const passwordSalt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const passwordHash = await pbkdf2Hex(password, passwordSalt);
  return { passwordHash, passwordSalt };
}

export async function verifyPassword(
  password: string,
  stored: { readonly passwordHash: string; readonly passwordSalt: string },
) {
  const candidate = await pbkdf2Hex(password, stored.passwordSalt);
  if (candidate.length !== stored.passwordHash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ stored.passwordHash.charCodeAt(i);
  }
  return diff === 0;
}

export function createToken(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function pbkdf2Hex(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(saltHex),
      iterations: 10_000,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}
