import {
  IconArrowLeft,
  IconArrowRight,
  IconBook2,
  IconFiles,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { useLayoutEffect, useRef } from "react";
import type { CaseSummary } from "../../config/cases.ts";
import type { LoomListing } from "../../config/catalog.ts";
import { caseCopy } from "../../content/cases.ts";
import { catalogCopy, modelLabel } from "../../content/catalog.ts";
import { CaseHighlight } from "../cases/CaseHighlight.tsx";
import { CopyButton, useCopy } from "../components/copy-button.tsx";
import { LanguageSwitch } from "../components/language-switch.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";

export type DetailTab = "overview" | "use" | "cases";

function inline(text: string) {
  return text
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.startsWith("`") ? <code key={part}>{part.slice(1, -1)}</code> : part,
    );
}

function Overview({ item }: { item: LoomListing }) {
  const lang = useSiteLanguage();
  const t = catalogCopy[lang];
  return (
    <>
      <dl className="execution-grid">
        <div>
          <dt>
            <IconArrowRight size={18} aria-hidden="true" />
            {t.input}
          </dt>
          <dd>{inline(item.input[lang])}</dd>
        </div>
        <div>
          <dt>
            <IconFiles size={18} aria-hidden="true" />
            {t.output}
          </dt>
          <dd>{inline(item.output[lang])}</dd>
        </div>
      </dl>
      {item.operations && (
        <section>
          <h3>{t.operations}</h3>
          {item.network && (
            <small className="common-conditions">
              {modelLabel(item, lang)} · {item.network[lang]}
            </small>
          )}
          <dl className="loom-operations">
            {item.operations.map((op) => (
              <div key={op.entryId}>
                <dt>{op.name[lang]}</dt>
                <dd>
                  {op.description[lang]}
                  {op.network && (
                    <small>
                      {modelLabel(op, lang)} · {op.network[lang]}
                    </small>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {item.how && (
        <section>
          <h3>{t.how}</h3>
          <p>{item.how[lang]}</p>
        </section>
      )}
    </>
  );
}

function Setup({ item }: { item: LoomListing }) {
  const lang = useSiteLanguage();
  const t = catalogCopy[lang];
  const command = useRef<HTMLElement>(null);
  const copy = useCopy(command);
  const { source } = item;
  return (
    <>
      <section>
        <h3>{t.start}</h3>
        <p className="loom-privacy">{item.privacy[lang]}</p>
        {item.trial && <small>{t.trial}</small>}
        <p>{inline(item.start[lang])}</p>
        {item.command && (
          <>
            <small>{inline(item.command.directory[lang])}</small>
            <div className="loom-command">
              <code ref={command}>{item.command.text}</code>
              <CopyButton action={copy} label={t.copy} />
            </div>
          </>
        )}
        <TerminalLink className="loom-guide" href={item.guide}>
          <IconBook2 size={18} aria-hidden="true" />
          {source ? t.englishGuide : t.guide}
        </TerminalLink>
      </section>
      <section>
        <h3>{t.requirements}</h3>
        <dl className="loom-requirements">
          <div>
            <dt>{t.usage}</dt>
            <dd>{item.requirements[lang]}</dd>
          </div>
          <div>
            <dt>{t.model}</dt>
            <dd>{modelLabel(item, lang)}</dd>
          </div>
          <div>
            <dt>{t.network}</dt>
            <dd>{item.network?.[lang] ?? t.depends}</dd>
          </div>
        </dl>
        <details>
          <summary>
            {t.technical}
            <IconPlus size={18} aria-hidden="true" />
          </summary>
          <p>
            {t.packageName}{" "}
            <code>
              {item.packageName} · {item.version}
            </code>
          </p>
          <p>{inline(item.technical[lang])}</p>
          {item.components.length > 0 && (
            <small>{item.components.join(" · ")}</small>
          )}
          {item.operations?.map((op) => (
            <small key={op.entryId}>
              {op.name[lang]} <code>{op.entryId}</code>
            </small>
          ))}
          {source && (
            <TerminalLink href={`${source.repo}/tree/${source.commit}`}>
              {t.source} {source.commit.slice(0, 8)}
            </TerminalLink>
          )}
        </details>
      </section>
    </>
  );
}

function RelatedCases({ cases }: { cases: CaseSummary[] }) {
  const lang = useSiteLanguage();
  const copy = caseCopy[lang];
  return (
    <section id="related">
      <h3>
        {catalogCopy[lang].related} <em>{cases.length}</em>
      </h3>
      {cases.map((study) => {
        const href = `/cases/${study.id}`;
        return (
          <article key={study.id} className="related-entry">
            <small>
              {copy.tested} {study.loomTitle} {study.version} ·{" "}
              {study.scope[lang]}
            </small>
            <h4>{study.title[lang]}</h4>
            <p>{study.summary[lang]}</p>
            <CaseHighlight item={study} compact />
            <div className="related-links">
              <TerminalLink href={href}>{copy.readCase}</TerminalLink>
              {study.featuredStage && study.featuredStep && (
                <TerminalLink href={`${href}#${study.featuredStage}`}>
                  {copy.seeStep(study.featuredStep)}
                </TerminalLink>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}

export function LoomDetails({
  item,
  items,
  cases,
  tab,
  openerId,
  select,
  close,
}: {
  item: LoomListing;
  items: LoomListing[];
  cases: CaseSummary[];
  tab: DetailTab;
  openerId: string | undefined;
  select: (id: string, tab?: DetailTab) => void;
  close: () => void;
}) {
  const lang = useSiteLanguage();
  const t = catalogCopy[lang];
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    const opener =
      openerId && document.getElementById(openerId)?.querySelector("button");
    element?.showModal();
    return () => {
      element?.close();
      (opener || document.getElementById("catalog-search"))?.focus();
    };
  }, [openerId]);

  const index = items.indexOf(item);
  function move(offset: number) {
    const next = items[(index + offset + items.length) % items.length];
    if (!next || next === item) return;
    if (dialog.current) dialog.current.scrollTop = 0;
    select(next.id);
  }

  const tabs: [DetailTab, string][] = [
    ["overview", t.overview],
    ["use", t.setup],
  ];
  if (cases.length) tabs.push(["cases", `${t.cases} ${cases.length}`]);

  return (
    <dialog
      ref={dialog}
      className="dossier"
      aria-labelledby="loom-title"
      closedby="any"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        if (
          e.altKey ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.nativeEvent.isComposing ||
          (e.target instanceof Element &&
            e.target.closest(
              "input, textarea, select, [contenteditable], details",
            )) ||
          window.getSelection()?.toString()
        )
          return;
        e.preventDefault();
        move(e.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <header className="dossier-bar">
        <span className="live-dot">{t.detail}</span>
        <LanguageSwitch />
        <button type="button" aria-label={t.close} onClick={close}>
          <IconX size={18} aria-hidden="true" />
          <span>{t.close}</span>
        </button>
      </header>
      <div className="paper-title">
        <small>
          v{item.version}{" "}
          <span>{item.source?.availability[lang] ?? t.example}</span>
        </small>
        <h2 id="loom-title">{item.title}</h2>
        <p>{item.summary[lang]}</p>
        {item.fit && <p>{item.fit[lang]}</p>}
        <div className="drawer-tabs">
          {tabs.map(([id, label]) => (
            <button
              type="button"
              key={id}
              data-tab={id}
              aria-pressed={id === tab}
              aria-controls="drawer-content"
              onClick={() => select(item.id, id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="paper-body" id="drawer-content" key={`${item.id}-${tab}`}>
        {tab === "overview" && <Overview item={item} />}
        {tab === "use" && <Setup item={item} />}
        {tab === "cases" && <RelatedCases cases={cases} />}
      </div>
      <div className="pager">
        <button
          type="button"
          disabled={items.length < 2}
          onClick={() => move(-1)}
        >
          <IconArrowLeft size={18} aria-hidden="true" />
          {t.previous}
        </button>
        <span role="status">
          <span className="sr-only">{item.title} </span>
          {String(index + 1).padStart(2, "0")} /{" "}
          {String(items.length).padStart(2, "0")}
        </span>
        <button
          type="button"
          disabled={items.length < 2}
          onClick={() => move(1)}
        >
          {t.next}
          <IconArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
