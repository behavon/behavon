import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

// The operator controls the directory tree. Never allow the client to choose
// a root, follow links inside it or overwrite an existing file.
export async function sessionFile(directory: string | null | undefined, name: string, writing: boolean): Promise<string> {
  if (directory === undefined) return name;
  const denied = new Error("Session path rejected");
  if (!directory?.trim() || /[:\0]/.test(name)) throw denied;
  const parts = name.split(/[\\/]/);
  if (parts.some(part => !part || /[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) throw denied;
  let current = await realpath(directory);
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const last = index === parts.length - 1;
    if (last && writing) {
      const existing = await lstat(current).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (existing) throw denied;
    } else {
      const stat = await lstat(current);
      if (last ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()) throw denied;
    }
  }
  return current;
}
