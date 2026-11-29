import { writeFile } from "node:fs/promises";
import { encodeUtf8 } from "@intloom/loom-sdk";

export async function createStoredFile(
  path: string,
  content: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  try {
    await writeFile(path, encodeUtf8(content), { flag: "wx" });
    return "saved";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return "exists";
    throw error;
  }
}
