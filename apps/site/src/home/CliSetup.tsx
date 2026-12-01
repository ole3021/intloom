import { useState } from "react";
import { homeCopy, helloCommand } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { Command } from "./Command.tsx";

const setupCommands = [
  "bun install --frozen-lockfile\nbun run build --filter=@intloom/cli\nbun install --frozen-lockfile\nbun run verify\nbun run build:dev",
  "intloom-dev check examples/hello-loom",
  "intloom-dev build examples/hello-loom",
] as const;

export function CliSetup() {
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  const copy = homeCopy[lang];
  const [step, setStep] = useState(0);
  const [nickname, setNickname] = useState("Ada");
  const [result, setResult] = useState("");
  const steps = zh ? ["安装", "校验", "构建"] : ["Set up", "Check", "Build"];
  return (
    <section className="chapter" id="cli">
      <SectionLabel number="03" meta="[ INPUT → OUTCOME ]">
        {copy.cliLabel}
      </SectionLabel>
      <div className="section-body">
        <div className="split">
          <h2>
            {copy.cliTitle[0]}
            <br />
            {copy.cliTitle[1]}
          </h2>
          <p>{copy.cliIntro}</p>
        </div>
        <div className="setup-grid">
          <ol className="steps">
            {[
              zh ? "准备本地 CLI" : "Prepare the local CLI",
              copy.checkHint,
              copy.buildHint,
            ].map((label, i) => (
              <li key={label}>
                <span>0{i + 1}.</span>
                <strong>{label}</strong>
              </li>
            ))}
          </ol>
          <div className="setup">
            <span className="micro accent">LOCAL SETUP / TERMINAL</span>
            <p className="small-note">
              Node 26.13.0 · Bun 1.4.4 ·{" "}
              {zh ? "在仓库根目录执行" : "From the repository root"}
            </p>
            <fieldset
              className="package-managers"
              aria-label={copy.authorCommands}
            >
              {steps.map((item, i) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={i === step}
                  onClick={() => setStep(i)}
                >
                  {item}
                </button>
              ))}
            </fieldset>
            <Command
              key={step}
              value={setupCommands[step] ?? setupCommands[0]}
            />
            <TerminalLink href="/docs/maintainers/development">
              {zh ? "开发环境指南" : "Setup guide"}
            </TerminalLink>
          </div>
        </div>
        <div className="terminal">
          <div className="terminal-pane">
            <div className="pane-label">
              01 / {zh ? "浏览器模拟" : "BROWSER SIMULATION"}
            </div>
            <Command value={helloCommand} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setResult(nickname.trim());
              }}
            >
              <label htmlFor="nickname">
                {zh ? "输入昵称" : "Provide a nickname."}
              </label>
              <input
                id="nickname"
                required
                maxLength={48}
                pattern=".*\S.*"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
              />
              <button className="run" type="submit">
                {zh ? "预览结果" : "Preview result"} ↵
              </button>
            </form>
          </div>
          <div className="terminal-pane terminal-result">
            <div className="pane-label">02 / {copy.output}</div>
            <div className="outcome" role="status">
              {result
                ? zh
                  ? `你好，${result}！`
                  : `Hello, ${result}.`
                : zh
                  ? "等待输入"
                  : "Waiting"}
              <em>_</em>
            </div>
            <span className="micro">
              {zh
                ? "模拟输出 · 未连接 Kernel"
                : "Simulated output · No connected Kernel run"}
            </span>
            <details className="sample-output">
              <summary>
                {zh ? "完整输出示例" : "Sample greeting and context"}
              </summary>
              <pre>{copy.sample}</pre>
            </details>
          </div>
        </div>
        <div className="textlinks">
          <TerminalLink href="/examples/hello-loom/README">
            {copy.helloGuide}
          </TerminalLink>
        </div>
      </div>
    </section>
  );
}
