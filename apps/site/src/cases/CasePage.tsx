import { Link, useHead, useLocation, useNavigate } from "@rspress/core/runtime";
import { IconArrowRight, IconPlus } from "@tabler/icons-react";
import { useLayoutEffect, useState } from "react";
import type { CaseScenario, CaseStudy } from "../../config/cases.ts";
import { summarizeCase } from "../../content/case-summary.ts";
import { caseCopy, caseValue } from "../../content/cases.ts";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { prose } from "./prose.tsx";
import { CaseHighlight } from "./CaseHighlight.tsx";
import { CaseSteps } from "./CaseSteps.tsx";

function useCasePosition(study: CaseStudy) {
  const location = useLocation();
  // The server cannot see the fragment. Render the same first step until hydration.
  const [route, setRoute] = useState<typeof location>();
  useLayoutEffect(() => setRoute(location), [location]);

  // Search can target a question or an individual conclusion in another scenario.
  const [fragment, group, option] = (route?.hash.slice(1) ?? "").split("--");
  const params = new URLSearchParams(route?.search);
  const scenario =
    study.scenarios.find(
      (s) => s.id === fragment || s.stages.some((step) => step.id === fragment),
    ) ??
    study.scenarios.find((s) => s.id === (group ?? params.get("group"))) ??
    study.scenarios[0];
  const stage =
    scenario?.stages.find((step) => step.id === fragment) ??
    scenario?.stages.find((step) => step.id === params.get("step")) ??
    scenario?.stages[0];

  useLayoutEffect(() => {
    if (!route?.hash || !fragment) return;
    const target = document.getElementById(
      fragment === scenario?.id || fragment === stage?.id
        ? "compare"
        : fragment,
    );
    if (!target) return;
    target.scrollIntoView({ behavior: "instant" });
    if (!document.activeElement?.closest(".case-select, .case-conclusion")) {
      target.querySelector("h2")?.focus({ preventScroll: true });
    }
  }, [route, fragment, scenario?.id, stage?.id]);

  // A section link can carry the reader's current scenario and step.
  const search = new URLSearchParams();
  if (scenario && scenario !== study.scenarios[0])
    search.set("group", scenario.id);
  if (stage && stage !== scenario?.stages[0]) search.set("step", stage.id);
  return { scenario, stage, option, search: search.toString() };
}

function Conclusion({
  scenario,
  label,
  option,
  search,
}: {
  scenario: CaseScenario;
  label: string;
  option: string | undefined;
  search: string;
}) {
  const lang = useSiteLanguage();
  const options = scenario.conclusion;
  const navigate = useNavigate();
  const selected = options[Number(option)]
    ? Number(option)
    : options.length - 1;
  return (
    <div className="case-conclusion">
      {options.length > 1 && (
        <fieldset aria-label={label}>
          {options.map((option, index) => (
            <button
              key={option.label.en}
              type="button"
              aria-pressed={index === selected}
              onClick={() =>
                navigate(
                  { search, hash: `criteria--${scenario.id}--${index}` },
                  { replace: true },
                )
              }
            >
              {option.label[lang]}
            </button>
          ))}
        </fieldset>
      )}
      <p aria-live="polite">{options[selected]?.text[lang]}</p>
    </div>
  );
}

export default function CasePage({ study }: { study: CaseStudy }) {
  const lang = useSiteLanguage();
  const copy = caseCopy[lang];
  const { scenario, stage, option, search } = useCasePosition(study);
  useHead({ title: `${study.title[lang]} · Intloom` });
  if (!scenario || !stage) return null;

  const { conditions, loomId, loomTitle, version, currentVersion } = study;
  const loomPath = `${lang === "zh" ? "/zh" : ""}/looms`;
  const caption =
    scenario.name[lang] +
    (scenario.subtitle ? ` · ${scenario.subtitle[lang]}` : "");
  const sections = [
    ["start", copy.start],
    ["method", copy.conditions],
    ["compare", copy.steps],
    ["findings", copy.results],
    ["criteria", copy.conclusion],
  ] as const;

  return (
    <main id="main" className="frame case-page" tabIndex={-1}>
      <div className="case-trail">
        <TerminalLink href="/cases">{copy.cases}</TerminalLink>
        <span aria-hidden="true">/</span>
        <a href={`${loomPath}#${loomId}`}>
          {loomTitle} {version}
        </a>
        <small>{copy.report}</small>
      </div>
      <header className="case-lead">
        <div>
          <h1>{study.title[lang]}</h1>
          <p>{prose(study.intro[lang])}</p>
          <small>{study.scope[lang]}</small>
        </div>
        <CaseHighlight item={summarizeCase(study)} inPage />
      </header>
      <nav className="case-contents" aria-label={copy.contents}>
        {sections.map(([hash, label]) => (
          <Link key={hash} to={{ search, hash }} replace>
            <span aria-hidden="true">#</span>
            {label}
          </Link>
        ))}
      </nav>
      <section id="start">
        {study.scenarios.map((s) => (
          <span hidden key={s.id} id={`start--${s.id}`} />
        ))}
        <header>
          <h2 tabIndex={-1}>{copy.startingPoint}</h2>
          <small>{caption}</small>
        </header>
        <p>{prose(scenario.context[lang])}</p>
        {scenario.questions?.length ? (
          <blockquote>
            {scenario.questions.map((question) => (
              <p key={question.en}>{prose(question[lang])}</p>
            ))}
          </blockquote>
        ) : null}
      </section>
      <section id="method">
        <h2 tabIndex={-1}>{copy.testConditions}</h2>
        <p>{prose(conditions.summary[lang])}</p>
        {conditions.details?.length ? (
          <details>
            <summary>
              <IconPlus size={18} aria-hidden="true" />
              {copy.method}
            </summary>
            <ul>
              {conditions.details.map((line) => (
                <li key={line.en}>{prose(line[lang])}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <CaseSteps
        study={study}
        scenario={scenario}
        stage={stage}
        caption={caption}
        search={search}
      />
      <section id="findings">
        <h2 tabIndex={-1}>{copy.results}</h2>
        <table className="case-results">
          <thead>
            <tr>
              <th scope="col">{study.resultsTitle[lang]}</th>
              <th scope="col">{copy.plain}</th>
              <th scope="col">{copy.withLoom(loomTitle)}</th>
            </tr>
          </thead>
          <tbody>
            {study.results.map((result) => (
              <tr key={result.label.en} data-featured={result.featured}>
                <th scope="row">
                  {result.label[lang]}
                  {result.note && <small>{result.note[lang]}</small>}
                </th>
                <td>{caseValue(result.plain, lang)}</td>
                <td>{caseValue(result.loom, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section id="criteria">
        {study.scenarios.flatMap((s) =>
          s.conclusion.map((choice, i) => (
            <span
              hidden
              key={`${s.id}-${choice.label.en}`}
              id={`criteria--${s.id}--${i}`}
            />
          )),
        )}
        <header>
          <h2 tabIndex={-1}>{study.closingTitle[lang]}</h2>
          <small>{scenario.name[lang]}</small>
        </header>
        <Conclusion
          search={search}
          scenario={scenario}
          option={option}
          label={study.closingTitle[lang]}
        />
        <footer className="case-return">
          <div>
            {loomTitle}
            <small>
              {copy.tested} {version}
              {version !== currentVersion &&
                ` · ${copy.catalog} ${currentVersion}`}
            </small>
          </div>
          <a className="case-primary" href={`${loomPath}?tab=use#${loomId}`}>
            {copy.usage(loomTitle)}
            <IconArrowRight size={18} aria-hidden="true" />
          </a>
        </footer>
      </section>
    </main>
  );
}
