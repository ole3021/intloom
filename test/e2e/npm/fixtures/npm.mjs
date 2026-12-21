import childProcess from "node:child_process";

export function npm(cwd, env, args) {
  const budget = 120_000;
  const run = (timeout) =>
    childProcess.execFileSync("npm", [...args, "--ignore-scripts"], {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
      timeout,
    });
  const deadline = Date.now() + budget;
  try {
    return run(budget);
  } catch (error) {
    // A reset while reading a response body can escape npm's fetch retries.
    const code = error.stderr?.match(/^npm (?:error|ERR!) code (\w+)/m)?.[1];
    const remaining = deadline - Date.now();
    if (
      args[0] !== "install" ||
      !["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(code) ||
      remaining <= 0
    )
      throw error;
    console.warn(
      `npm install: ${code}; retrying once with ${remaining}ms left`,
    );
    return run(remaining);
  }
}
