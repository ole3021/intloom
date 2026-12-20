import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
export function createContext(workDir) {
  const counts = { fsCalls: 0, processCalls: 0 };
  return {
    counts,
    context: {
      fs: {
        read: async ({ path }) => {
          counts.fsCalls++;
          return readFile(path, "utf8");
        },
        write: async ({ path, content }) => {
          counts.fsCalls++;
          await writeFile(path, content);
        },
        save: async ({ path, content, overwrite }) => {
          counts.fsCalls++;
          await writeFile(path, content, { flag: overwrite ? "w" : "wx" });
        },
        mkdir: async ({ path }) => {
          counts.fsCalls++;
          await mkdir(path, { recursive: true });
        },
      },
      process: {
        run: async ({ command, args, cwd = workDir, timeoutMs = 10000 }) => {
          counts.processCalls++;
          let stdout = "",
            stderr = "";
          const p = spawn(command, args, {
            cwd,
            env: { PATH: process.env.PATH },
            stdio: ["ignore", "pipe", "pipe"],
          });
          const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
          let error;
          p.stdout.on("data", (b) => {
            stdout += b.toString().slice(0, 5000);
          });
          p.stderr.on("data", (b) => {
            stderr += b.toString().slice(0, 5000);
          });
          p.on("error", (e) => {
            error = e.message;
          });
          const [exitCode, signal] = await new Promise((r) =>
            p.on("close", (...a) => r(a)),
          );
          clearTimeout(timer);
          return {
            exitCode,
            signal,
            stdout,
            stderr,
            status: error ? "launch-failed" : "exited",
          };
        },
      },
    },
  };
}
