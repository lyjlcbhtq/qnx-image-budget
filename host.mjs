import { createHash } from "node:crypto";
import { lstat, open, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

export async function folderReader(directory) {
  const root = await realpath(directory);
  if (!(await stat(root)).isDirectory()) throw new Error("Payload root must be a directory.");
  const cache = new Map();
  async function inspect(name) {
    const parts = name.split("/");
    if (parts.some(part => !part || part === "." || part === ".." || /[:\\\0]/u.test(part))) return null;
    let path = root;
    try {
      for (const part of parts) {
        path = join(path,part);
        const entry = await lstat(path);
        if (entry.isSymbolicLink()) return {kind:"symbolic link"};
      }
      const entry = await lstat(path);
      if (!entry.isFile()) return {kind:entry.isDirectory() ? "directory" : "special file"};
      const file = await open(path,"r");
      try {
        const hash = createHash("sha256");
        const header = Buffer.alloc(4);
        let bytes = 0;
        for await (const chunk of file.createReadStream({autoClose:false})) {
          if (bytes < 4) chunk.copy(header,bytes,0,4-bytes);
          hash.update(chunk);
          bytes += chunk.length;
        }
        return {kind:"file", bytes, sha:hash.digest("hex"), elf:bytes >= 4 && header.readUInt32BE(0) === 0x7f454c46};
      } finally { await file.close(); }
    } catch(error) {
      if (["ENOENT","ENOTDIR"].includes(error.code)) return null;
      throw error;
    }
  }
  return async name => {
    if (!cache.has(name)) cache.set(name,inspect(name));
    return cache.get(name);
  };
}
