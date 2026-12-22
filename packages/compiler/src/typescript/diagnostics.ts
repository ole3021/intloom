import { resolve } from "node:path";
import type { CompilerIssue } from "../contracts.ts";

export function typeScriptIssues(
  result: { code: number; output: string },
  cwd: string,
): CompilerIssue[] {
  const issues: CompilerIssue[] = [];
  for (const diagnostic of result.output.trim().split(/\r?\n(?=\S)/)) {
    const match = /^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/s.exec(
      diagnostic,
    );
    if (match) {
      const message = match[5] as string;
      let suggestion: string | undefined;
      if (/['"]node:|@types\/node/.test(message))
        suggestion =
          "Install @types/node in devDependencies, or in dependencies for exported Node types.";
      else if (match[4] === "TS7016" && /['"]\.\.?\//.test(message))
        suggestion =
          "Use a .ts or .mts source module instead of local JavaScript.";
      else if (match[4] === "TS2307")
        suggestion =
          "Check the import path and install the package declared in package.json.";
      issues.push({
        code: match[4] as string,
        message,
        ...(suggestion && { suggestion }),
        file: resolve(cwd, match[1] as string),
        line: Number(match[2]),
        column: Number(match[3]),
      });
    } else if (/^error TS2688: .*'node'/.test(diagnostic))
      issues.push({
        code: "TS2688",
        file: "package.json",
        message: "Cannot resolve the declared Node.js types.",
        suggestion: "Install @types/node in the Loom source directory.",
      });
    else if (/^error TS\d+:/.test(diagnostic))
      issues.push({ code: "TYPESCRIPT", message: diagnostic });
  }
  if (!issues.length)
    issues.push({
      code: "TYPESCRIPT",
      message: `TypeScript exited with code ${result.code}`,
    });
  return issues;
}
