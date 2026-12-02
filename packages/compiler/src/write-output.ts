import { cp, lstat, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
export async function writeOutput(packageDir: string, outputDir: string) {
  await mkdir(outputDir, { recursive: true });
  if (!(await lstat(outputDir)).isDirectory())
    throw new Error(`Output '${outputDir}' must be a directory`);
  for (const name of await readdir(outputDir))
    await rm(join(outputDir, name), { recursive: true, force: true });
  await cp(packageDir, outputDir, { recursive: true });
}
