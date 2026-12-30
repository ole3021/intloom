import { Link } from "@rspress/core/runtime";
import { IconArrowRight, IconFileDiff } from "@tabler/icons-react";
import type { CaseSummary } from "../../config/cases.ts";
import { caseCopy, caseValue } from "../../content/cases.ts";
import { useSiteLanguage } from "../site.ts";
import "../styles/cases.css";

export function CaseHighlight({
  item,
  compact = false,
  inPage = false,
}: {
  item: CaseSummary;
  compact?: boolean;
  inPage?: boolean;
}) {
  const lang = useSiteLanguage();
  const copy = caseCopy[lang];
  const { featured, featuredStep, featuredStage } = item;
  if (!featured) return null;

  const plain = caseValue(featured.plain, lang);
  const loom = caseValue(featured.loom, lang);
  const hash = `#${featuredStage ?? "findings"}`;
  const path = `${lang === "zh" ? "/zh" : ""}/cases/${item.id}`;
  return (
    <figure className="case-highlight" data-compact={compact}>
      <figcaption>
        <IconFileDiff size={18} aria-hidden="true" />
        <strong>{featured.label[lang]}</strong>
        {featured.note && <span>{featured.note[lang]}</span>}
      </figcaption>
      <dl data-long={Math.max(plain.length, loom.length) > 6}>
        <div>
          <dt>{copy.plain}</dt>
          <dd>{plain}</dd>
        </div>
        <div>
          <dt>{copy.withLoom(item.loomTitle)}</dt>
          <dd>{loom}</dd>
        </div>
      </dl>
      {!compact && (
        <Link to={inPage ? hash : path + hash} replace={inPage}>
          {inPage && <span aria-hidden="true">#</span>}
          {featuredStep ? copy.seeStep(featuredStep) : copy.seeResults}
          <IconArrowRight size={18} aria-hidden="true" />
        </Link>
      )}
    </figure>
  );
}
