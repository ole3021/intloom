import { homedir } from "node:os";
import { join } from "node:path";
import { cliName } from "./quote.ts";

export function location({ dataDir }: { dataDir?: string | undefined }) {
  if (dataDir) return { dataDir };
  return cliName === "intloom-dev"
    ? { dataDir: join(homedir(), ".intloom-dev") }
    : {};
}
