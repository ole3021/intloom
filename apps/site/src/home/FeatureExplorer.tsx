import { useLocation, useNavigate, useWindowSize } from "@rspress/core/runtime";
import {
  IconBook2,
  IconComponents,
  IconFileCheck,
  IconGitBranch,
  IconMessageCircleQuestion,
  IconShare,
} from "@tabler/icons-react";
import { useLayoutEffect, useState } from "react";
import { featureCaption, type HomeCopy } from "../../content/home.ts";
import { DecryptedText } from "../components/motion/decrypted-text.tsx";
import { SectionLabel } from "../components/section-label.tsx";
import { useSiteLanguage } from "../site.ts";
import { CompositionVisual } from "./feature-visuals/composition.tsx";
import { ExpertiseVisual } from "./feature-visuals/expertise.tsx";
import { OutcomeVisual } from "./feature-visuals/outcomes.tsx";
import { ReuseVisual } from "./feature-visuals/reuse.tsx";
import { InputVisual } from "./feature-visuals/input.tsx";
import diagram from "./feature-visuals/visuals.module.css";
import { WorkflowVisual } from "./feature-visuals/workflow.tsx";
import styles from "./features.module.css";

type FeatureId = HomeCopy["features"][number]["id"];

const visuals = {
  "feature-expertise": [IconBook2, ExpertiseVisual],
  "feature-composition": [IconComponents, CompositionVisual],
  "feature-input": [IconMessageCircleQuestion, InputVisual],
  "feature-rules": [IconGitBranch, WorkflowVisual],
  "feature-review": [IconFileCheck, OutcomeVisual],
  "feature-reuse": [IconShare, ReuseVisual],
} as const;

export function FeatureExplorer({ copy }: { copy: HomeCopy }) {
  const { features } = copy;
  const [active, setActive] = useState<FeatureId>(features[0].id);
  const zh = useSiteLanguage() === "zh";
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const compact = useWindowSize().width <= 520;
  useLayoutEffect(() => {
    const target = features.find(({ id }) => hash === `#${id}`);
    if (target) setActive(target.id);
  }, [hash, features]);

  function select(id: FeatureId) {
    void navigate(
      { hash: `#${id}`, search },
      { replace: true, state: { ignoreScroll: true } },
    );
  }

  return (
    <section className="chapter" id="features">
      <SectionLabel
        number="02"
        meta={`${String(features.length).padStart(2, "0")} / ${copy.featuresMeta}`}
      >
        <DecryptedText text={copy.featuresLabel} />
      </SectionLabel>
      <div className="section-body">
        <div className="split">
          <h2>{copy.featureHeading}</h2>
          <p>{copy.featureIntro}</p>
        </div>
        <div className={styles.explorer}>
          <div
            role="tablist"
            aria-label={copy.featuresLabel}
            aria-orientation={compact ? "horizontal" : "vertical"}
            className={styles.tabs}
          >
            {features.map(({ id, label }, i) => {
              const [TabIcon] = visuals[id];
              return (
                <button
                  type="button"
                  role="tab"
                  id={id}
                  key={id}
                  aria-controls={`${id}-panel`}
                  aria-selected={active === id}
                  tabIndex={active === id ? 0 : -1}
                  onClick={() => select(id)}
                  onKeyDown={(event) => {
                    const count = features.length;
                    const step = compact ? 3 : 1;
                    const positions: Record<string, number> = {
                      ArrowRight: (i + 1) % count,
                      ArrowDown: (i + step) % count,
                      ArrowLeft: (i + count - 1) % count,
                      ArrowUp: (i + count - step) % count,
                      Home: 0,
                      End: count - 1,
                    };
                    const index = positions[event.key];
                    if (index === undefined) return;
                    event.preventDefault();
                    const next = features[index];
                    if (next) {
                      select(next.id);
                      document.getElementById(next.id)?.focus();
                    }
                  }}
                >
                  <TabIcon size={20} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
          <div className={styles.panels}>
            {features.map((feature, i) => {
              const { id, title, body, benefit } = feature;
              const [Icon, Graphic] = visuals[id];
              const selected = active === id;
              return (
                <div
                  role="tabpanel"
                  id={`${id}-panel`}
                  aria-labelledby={id}
                  tabIndex={selected ? 0 : -1}
                  inert={!selected}
                  className={styles.panel}
                  key={id}
                >
                  <div>
                    <small className={`eyebrow ${styles.label}`}>
                      <Icon size={16} aria-hidden="true" />
                      {String(i + 1).padStart(2, "0")} /{" "}
                      {featureCaption(feature)}
                    </small>
                    <h3>
                      {title.map((phrase) => (
                        <span key={phrase}>{phrase}</span>
                      ))}
                    </h3>
                    <p>{body}</p>
                  </div>
                  <figure className={styles.figure}>
                    <svg
                      className={diagram.stage}
                      viewBox="0 0 240 240"
                      fill="none"
                      aria-hidden="true"
                    >
                      {selected && <Graphic zh={zh} />}
                    </svg>
                  </figure>
                  <div className={styles.benefit}>{benefit}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
