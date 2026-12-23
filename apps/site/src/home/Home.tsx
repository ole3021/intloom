import { useLocation, useNavigationType } from "@rspress/core/runtime";
import { useLayoutEffect } from "react";
import {
  IconClick,
  IconAdjustmentsHorizontal,
  IconInfoCircle,
  IconSwitchHorizontal,
  IconTargetArrow,
} from "@tabler/icons-react";
import { homeCopy, skillCommand } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { ScrollVelocity } from "../components/motion/scroll-velocity.tsx";
import { useSiteLanguage } from "../site.ts";
import { Hero } from "./Hero.tsx";
import { CliSetup } from "./CliSetup.tsx";
import { Command } from "./Command.tsx";
import { FeatureExplorer } from "./FeatureExplorer.tsx";
import { StudioPreview } from "./StudioPreview.tsx";
import "../styles/home.css";

const principleIcons = {
  "feature-simplicity": IconClick,
  "feature-models": IconSwitchHorizontal,
  "feature-history": IconAdjustmentsHorizontal,
  "feature-outcome": IconTargetArrow,
};

export default function Home() {
  const location = useLocation();
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    const { hash, state } = location;
    if (!hash || (navigation === "REPLACE" && state?.ignoreScroll)) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    const section = target.closest('[role="tablist"]') ?? target;
    section.scrollIntoView();
  }, [location, navigation]);
  const lang = useSiteLanguage();
  const copy = homeCopy[lang];
  return (
    <main id="main" className="home frame" tabIndex={-1}>
      <div className="home-lead">
        <Hero />
        <ScrollVelocity texts={copy.ticker} />
      </div>
      <section className="chapter" id="principle">
        <SectionLabel
          number="01"
          meta={`${String(copy.principles.length).padStart(2, "0")} / ${copy.principleMeta}`}
        >
          {copy.principleLabel}
        </SectionLabel>
        <div className="section-body principle">
          <div className="principle-statement">
            <span aria-hidden="true">[</span>
            <h2>
              {copy.principleHeading[0]}
              <br />
              <em>{copy.principleHeading[1]}</em>
            </h2>
            <span aria-hidden="true">]</span>
          </div>
          <p>{copy.principleNote}</p>
        </div>
        <dl className="symbolbar">
          {copy.principles.map(({ id, label, body }) => {
            const Icon = principleIcons[id];
            return (
              <div key={id} id={id}>
                <dt>
                  <Icon size={20} aria-hidden="true" />
                  {label}
                </dt>
                <dd>{body}</dd>
              </div>
            );
          })}
        </dl>
      </section>
      <FeatureExplorer copy={copy} />
      <aside className="relationship" id="relationship" role="note">
        <IconInfoCircle size={16} aria-hidden="true" />
        <p>
          <span>{copy.relationship[0]}</span>{" "}
          <span>{copy.relationship[1]}</span>
        </p>
      </aside>
      <CliSetup />
      <StudioPreview studio={copy.studio} />
      <section
        id="loom-develop"
        className="chapter"
        aria-labelledby="develop-title"
      >
        <SectionLabel number="05" meta="AGENT SKILL">
          {copy.develop.label}
        </SectionLabel>
        <div className="section-body develop">
          <h2 id="develop-title">{copy.develop.title}</h2>
          <div>
            <p>{copy.develop.intro}</p>
            <Command value={skillCommand} />
            <TerminalLink href="/docs/develop/with-ai">
              {copy.develop.guide}
            </TerminalLink>
          </div>
        </div>
      </section>
      <section id="faq" className="chapter" aria-label={copy.faqLabel}>
        <SectionLabel number="06" meta="FAQ">
          {copy.faqLabel}
        </SectionLabel>
        <div className="section-body faq">
          <div className="faq-intro">
            <h2 id="faq-title">
              {copy.faqHeading[0]}{" "}
              <em className="square-stop">{copy.faqHeading[1]}</em>
            </h2>
            <p>{copy.faqIntro}</p>
            <TerminalLink href="/docs/develop/first-loom">
              {copy.faqGuide}
            </TerminalLink>
          </div>
          <div className="faq-list">
            {copy.faq.map(({ id, question, answer }, index) => (
              <details key={id} id={id} name="home-faq">
                <summary>
                  <span className="faq-number" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}.
                  </span>
                  <span>{question}</span>
                  <span className="faq-toggle" aria-hidden="true" />
                </summary>
                {answer.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </details>
            ))}
          </div>
        </div>
      </section>
      <section className="closing">
        <div className="closing-title">
          <h2 lang="en">
            Stay in <em className="square-stop">the loom</em>
          </h2>
        </div>
        <div className="textlinks">
          <TerminalLink href="/looms">{copy.looms}</TerminalLink>
          <TerminalLink href="/docs/">{copy.docs}</TerminalLink>
        </div>
      </section>
    </main>
  );
}
