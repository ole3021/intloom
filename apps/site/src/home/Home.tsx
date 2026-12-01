import { useScrollAfterNav } from "@rspress/core/theme-original";
import {
  IconComponents,
  IconRepeat,
  IconTargetArrow,
} from "@tabler/icons-react";
import { homeCopy } from "../../content/home.ts";
import entries from "../../data/looms.yaml";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { ScrollVelocity } from "../components/motion/scroll-velocity.tsx";
import { useSiteLanguage, authoringUrl } from "../site.ts";
import { Hero } from "./Hero.tsx";
import { CliSetup } from "./CliSetup.tsx";
import { FeatureExplorer } from "./FeatureExplorer.tsx";
import { StudioPreview } from "./StudioPreview.tsx";
import "../styles/home.css";

export default function Home() {
  useScrollAfterNav();
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  const copy = homeCopy[lang];
  const looms = zh ? "/zh/looms" : "/looms";
  return (
    <main id="main" className="home frame" tabIndex={-1}>
      <div className="home-lead">
        <Hero />
        <ScrollVelocity texts={copy.ticker} />
      </div>
      <section className="chapter" id="principle">
        <SectionLabel number="01" meta="[ LOOM FIRST ]">
          {copy.principleLabel}
        </SectionLabel>
        <div className="section-body principle">
          <h2>
            {copy.principleHeading.slice(0, 3).map((line) => (
              <span className="headline-line" key={line}>
                {line}
              </span>
            ))}
            <em>{copy.principleHeading[3]}</em>
          </h2>
          <div className="principle-copy">
            <div className="feature-symbol" aria-hidden="true">
              [ → ]
            </div>
            <span className="micro accent">FROM INTENTION TO OUTCOME</span>
            <p>{copy.principleNote}</p>
            <TerminalLink href="#features">{copy.featuresLabel}</TerminalLink>
          </div>
        </div>
        <div className="symbolbar">
          {[
            { Icon: IconComponents, label: zh ? "可组合" : "COMPOSABLE" },
            {
              Icon: IconTargetArrow,
              label: zh ? "结果驱动" : "OUTCOME-DRIVEN",
            },
            { Icon: IconRepeat, label: zh ? "可复用" : "REUSABLE" },
          ].map(({ Icon, label }) => (
            <div key={label}>
              <Icon size={24} aria-hidden="true" />
              {label}
            </div>
          ))}
        </div>
      </section>
      <FeatureExplorer copy={copy} />
      <CliSetup />
      <section className="chapter" id="looms">
        <SectionLabel number="04" meta="[ EXAMPLE INDEX ]">
          {copy.looms}
        </SectionLabel>
        <div className="section-body">
          <div className="split">
            <h2>{copy.catalogHeading}</h2>
            <p>
              {zh
                ? "选择一个示例，查看所需输入和交付结果。"
                : "Choose an example to see the input it needs and the outcome it delivers."}
            </p>
          </div>
          <div className="loom-list">
            {entries.map((item, i) => (
              <details key={item.id}>
                <summary>
                  <span className="micro">
                    {String(i + 1).padStart(3, "0")}
                  </span>
                  <span className="loom-symbol">{item.kind}</span>
                  <strong className="loom-title">{item.title}</strong>
                  <span>{item.summary[lang]}</span>
                  <span className="expand" aria-hidden="true" />
                </summary>
                <div className="detail">
                  <p>
                    <em>{zh ? "输入" : "INPUT"}</em> {item.input[lang]}
                  </p>
                  <p>
                    <em>{zh ? "结果" : "OUTCOME"}</em> {item.output[lang]}
                  </p>
                  <TerminalLink href={item.guide}>
                    {zh ? "示例指南" : "Example guide"}
                  </TerminalLink>
                </div>
              </details>
            ))}
          </div>
          <div className="textlinks">
            <TerminalLink href={looms}>{copy.looms}</TerminalLink>
          </div>
        </div>
      </section>
      <section className="chapter" id="author">
        <SectionLabel number="05" meta="[ FOR DEVELOPERS ]">
          {copy.authorLabel}
        </SectionLabel>
        <div className="section-body author">
          <div>
            <h2>
              {copy.authorHeading[0]}
              <br />
              {copy.authorHeading[1]}
            </h2>
            <p>{copy.authorBody}</p>
            <div className="textlinks">
              <TerminalLink href={authoringUrl}>
                {copy.authorGuide}
              </TerminalLink>
              <TerminalLink href="/docs/loom-authoring/SKILL">
                {copy.agentGuide}
              </TerminalLink>
            </div>
          </div>
          <pre className="code">
            <em>examples/hello-loom/</em>
            {
              "\n├─ loom.yaml\n├─ package.json\n├─ src/\n│  ├─ hello.ts\n│  ├─ messages.ts\n│  └─ weather.ts\n└─ README.md"
            }
          </pre>
        </div>
      </section>
      <StudioPreview copy={copy} />
      <section className="closing">
        <span className="micro">
          <i className="hatch" /> INTLOOM / OUTCOME FIRST
        </span>
        <h2>
          {copy.closing[0]}
          <br />
          <em>{copy.closing[1]}</em>
        </h2>
        <div className="textlinks">
          <TerminalLink href={looms}>{copy.looms}</TerminalLink>
          <TerminalLink href="/docs/">{copy.docs}</TerminalLink>
        </div>
      </section>
    </main>
  );
}
