import { useScrollAfterNav } from "@rspress/core/theme-original";
import {
  IconBrain,
  IconChecklist,
  IconClick,
  IconRepeat,
} from "@tabler/icons-react";
import { homeCopy } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { ScrollVelocity } from "../components/motion/scroll-velocity.tsx";
import { useSiteLanguage } from "../site.ts";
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
          <div className="principle-statement">
            <span aria-hidden="true">[</span>
            <h2>
              {copy.principleHeading[0]}
              <br />
              <em>{copy.principleHeading[1]}</em>
              <br />
              {copy.principleHeading[2]}
              <br />
              <em>{copy.principleHeading[3]}</em>
            </h2>
            <span aria-hidden="true">]</span>
          </div>
          <p>{copy.principleNote}</p>
        </div>
        <div className="symbolbar">
          {[
            { Icon: IconClick, label: zh ? "简单" : "SIMPLICITY" },
            { Icon: IconBrain, label: zh ? "专业" : "EXPERTISE" },
            { Icon: IconRepeat, label: zh ? "复用" : "REUSE" },
            { Icon: IconChecklist, label: zh ? "验证" : "VALIDATION" },
          ].map(({ Icon, label }) => (
            <div key={label}>
              <Icon size={24} aria-hidden="true" />
              {label}
            </div>
          ))}
        </div>
      </section>
      <FeatureExplorer copy={copy} />
      <section
        id="example"
        className="chapter section-body run-example"
        aria-labelledby="example-title"
      >
        <div className="split">
          <h2 id="example-title">{copy.example.title}</h2>
          <p>{copy.example.intro}</p>
        </div>
        <div className="example-runs">
          {copy.example.runs.map((run, i) => (
            <article key={run.input}>
              <span className="eyebrow">
                {zh ? "输入" : "Input"} / 0{i + 1}
              </span>
              <h3>{run.input}</h3>
              <p>{run.finding}</p>
              <div className="example-result">
                <span>{zh ? "交付" : "Delivery"}</span>
                {run.result}
              </div>
            </article>
          ))}
        </div>
        <TerminalLink href="/examples/meeting-notes/README">
          {copy.example.guide}
        </TerminalLink>
      </section>
      <CliSetup />
      <StudioPreview copy={copy} />
      <section
        id="faq"
        className="chapter section-body faq"
        aria-labelledby="faq-title"
      >
        <h2 id="faq-title">{copy.faqTitle}</h2>
        <div>
          {copy.faq.map(({ question, answer }) => (
            <details key={question}>
              <summary>
                {question}
                <span className="faq-toggle" aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="closing">
        <h2 lang="en">
          Stay in <em>the loom</em>
        </h2>
        <div className="textlinks">
          <TerminalLink href={looms}>{copy.looms}</TerminalLink>
          <TerminalLink href="/docs/">{copy.docs}</TerminalLink>
        </div>
      </section>
    </main>
  );
}
