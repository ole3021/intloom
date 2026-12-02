import { useState } from "react";
import { cliRelease, homeCopy, installTools } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { Command } from "./Command.tsx";

export function CliSetup() {
  const lang = useSiteLanguage();
  const copy = homeCopy[lang];
  const [tool, setTool] = useState<(typeof installTools)[number]>(
    installTools[0],
  );
  return (
    <section className="chapter" id="cli">
      <SectionLabel number="03" meta={`[ CLI ${cliRelease} ]`}>
        {copy.cliLabel}
      </SectionLabel>
      <div className="section-body">
        <h2>{copy.cliTitle}</h2>
        <ol className="cli-steps">
          <li>
            <div>
              <h3>{copy.cliInstall}</h3>
              <p>{copy.cliInstallNote}</p>
            </div>
            <div>
              <fieldset className="cli-tools">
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
              <Command
                key={tool.name}
                value={`${tool.install} intloom@${cliRelease}\nintloom --version`}
              />
            </div>
          </li>
          <li>
            <div>
              <h3>{copy.cliStart}</h3>
              <p>{copy.cliStartNote}</p>
            </div>
            <Command value="intloom startup" />
          </li>
          <li>
            <div>
              <h3>{copy.cliRun}</h3>
              <p>{copy.cliRunNote}</p>
            </div>
            <div>
              <Command
                value={
                  "intloom install PACKAGE\nintloom run LOOM_NAME\nintloom run LOOM_NAME COMMAND --input @input.json\nintloom status RUN_ID --watch"
                }
              />
              <p className="cli-hint">{copy.cliTemplates}</p>
            </div>
          </li>
        </ol>
        <aside className="cli-development">
          <p>{copy.cliDevNote}</p>
          <div className="textlinks">
            <TerminalLink href="/docs/maintainers/development#development-cli">
              {copy.cliSetupGuide}
            </TerminalLink>
            <TerminalLink href="/packages/kernel/README#npm-loom-discovery">
              {copy.cliRunGuide}
            </TerminalLink>
          </div>
        </aside>
      </div>
    </section>
  );
}
