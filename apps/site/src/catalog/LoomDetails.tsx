import { IconArrowLeft, IconArrowRight, IconX } from "@tabler/icons-react";
import { useLayoutEffect, useRef } from "react";
import type { LoomListing } from "../../config/catalog.ts";
import { catalogCopy, modelLabel } from "../../content/catalog.ts";
import { LanguageSwitch } from "../components/language-switch.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";

export function LoomDetails({
  item,
  items,
  select,
  close,
}: {
  item: LoomListing;
  items: LoomListing[];
  select: (id: string) => void;
  close: () => void;
}) {
  const lang = useSiteLanguage();
  const t = catalogCopy[lang];
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const firstId = useRef(item.id);
  useLayoutEffect(() => {
    const element = dialog.current;
    const opener = document
      .getElementById(firstId.current)
      ?.querySelector("button");
    element?.showModal();
    return () => {
      element?.close();
      opener?.focus();
    };
  }, []);

  const index = items.indexOf(item);
  function move(offset: number) {
    const next = items[(index + offset + items.length) % items.length];
    if (!next || next === item) return;
    if (body.current) body.current.scrollTop = 0;
    select(next.id);
  }

  return (
    <dialog
      ref={dialog}
      className="dossier"
      aria-labelledby="loom-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <article className="dossier-paper">
        <header className="dossier-bar">
          <span className="live-dot">{t.detail}</span>
          <LanguageSwitch />
          <button type="button" onClick={close}>
            <IconX size={16} aria-hidden="true" />
            {t.close}
          </button>
        </header>
        <div className="paper-body" ref={body}>
          <div className="paper-title">
            <small>{item.components.join(" · ")}</small>
            <h2 id="loom-title">{item.title}</h2>
            <p>{item.summary[lang]}</p>
          </div>
          <dl className="execution-grid">
            <div>
              <dt>{t.input}</dt>
              <dd>{item.input[lang]}</dd>
            </div>
            <div>
              <dt>{t.output}</dt>
              <dd>{item.output[lang]}</dd>
            </div>
            <div>
              <dt>{t.model}</dt>
              <dd>{modelLabel(item, lang)}</dd>
            </div>
            <div>
              <dt>{t.packageName}</dt>
              <dd>
                <code>{item.packageName}</code>
              </dd>
            </div>
          </dl>
          <TerminalLink href={item.guide}>{t.guide}</TerminalLink>
        </div>
        <div className="pager">
          <button
            type="button"
            disabled={items.length < 2}
            onClick={() => move(-1)}
          >
            <IconArrowLeft size={16} aria-hidden="true" />
            {t.previous}
          </button>
          <span role="status">
            <span className="sr-only">{item.title} </span>
            {index + 1} / {items.length}
          </span>
          <button
            type="button"
            disabled={items.length < 2}
            onClick={() => move(1)}
          >
            {t.next}
            <IconArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </article>
    </dialog>
  );
}
