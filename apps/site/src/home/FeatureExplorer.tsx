import {
  IconBrain,
  IconCode,
  IconPackage,
  IconPackageExport,
  IconRoute,
  IconChecklist,
} from "@tabler/icons-react";
import { useState } from "react";
import type { HomeCopy } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import { CompositionVisual } from "../components/feature-visuals/composition.tsx";
import { WorkflowVisual } from "../components/feature-visuals/workflow.tsx";
import { OutcomeVisual } from "../components/feature-visuals/outcomes.tsx";
import { ReuseVisual } from "../components/feature-visuals/reuse.tsx";
import { DecryptedText } from "../components/motion/decrypted-text.tsx";
import diagram from "../components/feature-visuals/visuals.module.css";
import { useSiteLanguage } from "../site.ts";

const visuals = [
  [IconBrain, CompositionVisual],
  [
    IconCode,
    "export default {\n  fn: helloFn,\n  outputSchema: z.string(),\n} satisfies CodeDefinition<HelloInput, string>;",
  ],
  [IconRoute, WorkflowVisual],
  [IconChecklist, OutcomeVisual],
  [
    IconPackage,
    "# loom.yaml\nname: Hello Loom\nentry: ./src/hello.ts\ninputSchema: ./src/hello.ts#helloInputSchema",
  ],
  [IconPackageExport, ReuseVisual],
] as const;

export function FeatureExplorer({ copy }: { copy: HomeCopy }) {
  const [active, setActive] = useState(0);
  const zh = useSiteLanguage() === "zh";
  return (
    <section className="chapter" id="features">
      <SectionLabel
        number="02"
        meta={`${String(copy.features.length).padStart(2, "0")} / ${zh ? "项能力" : "CAPABILITIES"}`}
      >
        <DecryptedText text={copy.featuresLabel} />
      </SectionLabel>
      <div className="section-body">
        <div className="split">
          <h2>{copy.featureHeading}</h2>
          <p>{copy.featureIntro}</p>
        </div>
        <div className="explorer">
          <div role="tablist" aria-label={copy.featuresLabel} className="tabs">
            {copy.features.map((item, i) => {
              const [TabIcon] = visuals[i] ?? visuals[0];
              return (
                <button
                  type="button"
                  role="tab"
                  id={`feature-${i}`}
                  key={item.label}
                  aria-label={item.label}
                  aria-controls={`feature-panel-${i}`}
                  aria-selected={active === i}
                  tabIndex={i === active ? 0 : -1}
                  onClick={() => setActive(i)}
                  onKeyDown={(event) => {
                    const last = visuals.length - 1;
                    const positions: Record<string, number> = {
                      ArrowRight: (i + 1) % visuals.length,
                      ArrowDown: (i + 1) % visuals.length,
                      ArrowLeft: (i + last) % visuals.length,
                      ArrowUp: (i + last) % visuals.length,
                      Home: 0,
                      End: last,
                    };
                    const next = positions[event.key];
                    if (next === undefined) return;
                    event.preventDefault();
                    setActive(next);
                    document.getElementById(`feature-${next}`)?.focus();
                  }}
                >
                  <TabIcon size={20} />
                  <span className="tab-name">{item.label}</span>
                  <span className="tab-short">{item.short}</span>
                </button>
              );
            })}
          </div>
          <div className="feature-panel" id="feature-panel">
            {copy.features.map((feature, i) => {
              const [Icon, Graphic] = visuals[i] ?? visuals[0];
              return (
                <div
                  role="tabpanel"
                  id={`feature-panel-${i}`}
                  aria-labelledby={`feature-${i}`}
                  inert={active !== i}
                  className="feature-content"
                  key={feature.label}
                >
                  <div className="feature-copy">
                    <small className="eyebrow">
                      <Icon size={16} /> {feature.label}
                    </small>
                    <h3>{feature.title}</h3>
                    <p>{feature.body}</p>
                  </div>
                  <figure className="feature-figure">
                    {typeof Graphic === "string" ? (
                      <pre className="code">
                        <code>{Graphic}</code>
                      </pre>
                    ) : (
                      <svg
                        className={diagram.stage}
                        viewBox="0 0 240 240"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          className={diagram.registration}
                          d="M24 42V24h18m156 0h18v18M24 198v18h18m156 0h18v-18"
                        />
                        {active === i && <Graphic zh={zh} />}
                      </svg>
                    )}
                  </figure>
                  <code className="feature-flow">{feature.flow}</code>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
