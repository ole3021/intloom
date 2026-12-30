import { Link } from "@rspress/core/runtime";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconFiles,
  IconFileText,
  IconLink,
  IconX,
} from "@tabler/icons-react";
import { useRef } from "react";
import type { CaseScenario, CaseStage, CaseStudy } from "../../config/cases.ts";
import { caseCopy, caseValue } from "../../content/cases.ts";
import { useCopy } from "../components/copy-button.tsx";
import { useSiteLanguage } from "../site.ts";
import { prose } from "./prose.tsx";

function CopyStep({ id }: { id: string }) {
  const copy = caseCopy[useSiteLanguage()];
  const ref = useRef<HTMLButtonElement>(null);
  const { state, copy: copyLink } = useCopy(ref, () => {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = id;
    return url.href;
  });
  const Icon = { idle: IconLink, copied: IconCheck, failed: IconX }[state];
  const feedback = state === "idle" ? "" : copy[state];
  return (
    <button
      ref={ref}
      type="button"
      aria-label={copy.copyStep}
      title={copy.copyStep}
      data-state={state}
      onClick={copyLink}
    >
      <Icon size={18} aria-hidden="true" />
      <span role="status">{feedback || copy.copy}</span>
    </button>
  );
}

function stepNumber(index: number) {
  return String(index + 1).padStart(2, "0");
}

export function CaseSteps({
  study,
  scenario,
  stage,
  caption,
  search,
}: {
  study: CaseStudy;
  scenario: CaseScenario;
  stage: CaseStage;
  caption: string;
  search: string;
}) {
  const lang = useSiteLanguage();
  const copy = caseCopy[lang];
  const { stages } = scenario;
  const index = stages.indexOf(stage);
  const previous = stages[index - 1];
  const next = stages[index + 1];
  const { change } = stage;

  return (
    <section id="compare" className="case-compare">
      {/* Every search result has a destination in static HTML, even for inactive scenarios. */}
      <div className="case-targets" aria-hidden="true">
        {study.scenarios
          .flatMap((group) => [group, ...group.stages])
          .map(({ id }) => (
            <span key={id} id={id} />
          ))}
      </div>
      <header>
        <h2 tabIndex={-1}>{copy.comparison}</h2>
        {study.scenarios.length > 1 && (
          <nav
            className="case-select case-groups"
            aria-label={copy.chooseScenario}
          >
            {study.scenarios.map((group) => (
              <Link
                key={group.id}
                to={`#${group.id}`}
                replace
                aria-current={group === scenario ? "location" : undefined}
              >
                {group.name[lang]}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <p>{caption}</p>
      <nav className="case-select case-steps" aria-label={copy.chooseStep}>
        {stages.map((step, i) => (
          <Link
            key={step.id}
            to={`#${step.id}`}
            replace
            aria-current={step === stage ? "step" : undefined}
          >
            <span>{stepNumber(i)}</span>
            <span>{step.title[lang]}</span>
          </Link>
        ))}
      </nav>
      <article id={`panel-${stage.id}`}>
        <header className="case-task">
          <h3>
            <span>{copy.step(index + 1)}</span>
            {stage.title[lang]}
          </h3>
          <p>{prose(stage.input[lang])}</p>
          <CopyStep key={stage.id} id={stage.id} />
        </header>
        {change && (
          <div className="case-change">
            <div>
              <small>{change.label[lang]}</small>
              <div>
                {caseValue(change.before, lang)}
                <IconArrowRight size={26} aria-hidden="true" />
                {caseValue(change.after, lang)}
              </div>
              <span>{change.verdict[lang]}</span>
            </div>
            <p>{prose(change.note[lang])}</p>
          </div>
        )}
        <div className="case-sides">
          <section>
            <h4>
              <IconFileText size={18} aria-hidden="true" />
              {copy.plain}
            </h4>
            <p>{prose(stage.plain[lang])}</p>
          </section>
          <section>
            <h4>
              <IconFiles size={18} aria-hidden="true" />
              {copy.withLoom(study.loomTitle)}
            </h4>
            <p>{prose(stage.loom[lang])}</p>
          </section>
        </div>
      </article>
      <div className="case-stepper">
        <Link
          replace
          to={previous ? `#${previous.id}` : { search, hash: "start" }}
        >
          <IconArrowLeft size={18} aria-hidden="true" />
          {previous ? copy.previous : copy.startingPoint}
        </Link>
        <small aria-live="polite">
          {stepNumber(index)} / {stepNumber(stages.length - 1)}
        </small>
        <Link replace to={next ? `#${next.id}` : { search, hash: "findings" }}>
          {next ? copy.next : copy.results}
          <IconArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
