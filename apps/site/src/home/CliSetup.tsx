import { IconArrowRight } from "@tabler/icons-react";
import { useState } from "react";
import { cliRelease, homeCopy, installTools } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { type CliMode, cliModes, CliPreview } from "./CliPreview.tsx";
import { Command } from "./Command.tsx";
import styles from "./cli.module.css";

export function CliSetup() {
  const lang = useSiteLanguage();
  const copy = homeCopy[lang];
  const [mode, setMode] = useState<CliMode>("interactive");
  const [tool, setTool] = useState<(typeof installTools)[number]>(
    installTools[0],
  );

  return (
    <section className="chapter" id="cli" aria-labelledby="cli-title">
      <SectionLabel number="03" meta={`CLI ${cliRelease}`}>
        {copy.cliLabel.toUpperCase()}
      </SectionLabel>
      <div className={`section-body ${styles.body}`}>
        <div className={styles.introduction}>
          <h2 id="cli-title">{copy.cliTitle}</h2>
          <p>{copy.cliIntro}</p>
          <TerminalLink className={styles.guide} href="/docs/cli/overview">
            {copy.cliRunGuide}
          </TerminalLink>
        </div>
        <div className={styles.layout}>
          <ol className={styles.steps}>
            <li>
              <h3>{copy.cliInstall}</h3>
              <p>{copy.cliInstallNote}</p>
              <fieldset className={styles.tools}>
                <legend className="sr-only">{copy.cliManager}</legend>
                {installTools.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    aria-pressed={item === tool}
                    onClick={() => setTool(item)}
                  >
                    {item.name}
                  </button>
                ))}
              </fieldset>
              <Command key={tool.name} value={tool.install} />
            </li>
            {cliModes.map((id) => (
              <li key={id}>
                <button
                  className={styles.mode}
                  type="button"
                  aria-pressed={mode === id}
                  aria-controls="cli-demo"
                  aria-label={copy.cliPreview[id]}
                  aria-describedby={`cli-${id}-note`}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setMode(id);
                  }}
                  onClick={() => setMode(id)}
                >
                  <strong>
                    {copy.cliPreview[id]}
                    <IconArrowRight size={20} aria-hidden="true" />
                  </strong>
                  <span id={`cli-${id}-note`}>{copy.cliModes[id]}</span>
                </button>
              </li>
            ))}
          </ol>
          <CliPreview
            copy={copy.cliPreview}
            mode={mode}
            onModeChange={setMode}
          />
        </div>
      </div>
    </section>
  );
}
