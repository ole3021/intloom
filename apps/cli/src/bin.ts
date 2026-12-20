#!/usr/bin/env node
import { common, describeError } from "./i18n/common.ts";
import { isTerminal } from "./i18n/resolve.ts";
import { route } from "./route.ts";

async function main() {
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  if (major < 26 || (major === 26 && minor < 4)) {
    console.error(common.node);
    return 2;
  }
  const next = route(process.argv.slice(2), isTerminal);
  switch (next.mode) {
    case "command": {
      const code = (await import("./command/static.ts")).showStatic(next.args);
      if (code !== undefined) return code;
      return (await import("./command/app.ts")).runCommand(next.args);
    }
    case "workspace":
      return (await import("./interactive/launch.ts")).launch(next.options);
    case "follow":
      return (await import("./command/follow.ts")).follow(
        next.runId,
        next.dataDir,
      );
    case "usage":
      console.error(
        isTerminal
          ? common.target
          : common.terminal(process.env.INTLOOM_CLI_NAME ?? "intloom"),
      );
      return 2;
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(describeError(error));
  process.exitCode = 1;
}
