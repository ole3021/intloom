import { useEffect, useRef, useState } from "react";
import { IconTools } from "@tabler/icons-react";
import { helloCommand, homeCopy, subtitleText } from "../../content/home.ts";
import { useSiteLanguage } from "../site.ts";
import { useMotionControl } from "../motion/motion-provider.tsx";
import { TerminalLink } from "../components/terminal-link.tsx";
import { Command } from "./Command.tsx";
import { mountPacketLoom } from "./packet-loom.ts";

export function Hero() {
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  const copy = homeCopy[lang];
  const { before, verbs, after } = copy.subtitle;
  const [prefix, suffix] = copy.headline[0].split(copy.highlight);
  const [phrase, setPhrase] = useState(0);
  const [manual, setManual] = useState(false);
  const [available, setAvailable] = useState(false);
  const { paused, toggle } = useMotionControl();
  const hero = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const subtitle = useRef<HTMLParagraphElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const renderer = useRef<ReturnType<typeof mountPacketLoom>>(undefined);
  useEffect(() => {
    if (
      !hero.current ||
      !canvas.current ||
      !subtitle.current ||
      !status.current
    )
      return;
    renderer.current = mountPacketLoom(
      hero.current,
      canvas.current,
      subtitle.current,
      status.current,
      () => setPhrase((i) => (i + 1) % verbs.length),
    );
    setAvailable(Boolean(renderer.current));
    return () => renderer.current?.dispose();
  }, [verbs.length]);
  useEffect(() => renderer.current?.setPaused(paused), [paused]);
  useEffect(() => renderer.current?.setManual(manual), [manual]);
  return (
    <>
      <div className="notice">
        <span>
          <IconTools size={14} aria-hidden="true" />
          {zh
            ? "开发中，尚不适合生产环境。"
            : "Under development. Not ready for production."}
        </span>
        <span className="dev-status">STATUS / DEV</span>
      </div>
      <section className="hero" ref={hero} aria-labelledby="hero-heading">
        <canvas ref={canvas} aria-hidden="true" tabIndex={-1} />
        <div className="veil" />
        <div className="hero-content">
          <div className="hero-meta">
            <span>
              <i className="hatch" /> AI-NATIVE FRAMEWORK
            </span>
            <span>[ INTENT → OUTCOME ]</span>
          </div>
          <h1 id="hero-heading">
            <span className="headline-line">
              {prefix}
              <em>{copy.highlight}</em>
              {suffix}
            </span>
            <span className="headline-line">{copy.headline[1]}</span>
          </h1>
          <p className="hero-subtitle" ref={subtitle}>
            <span className="sr-only">{subtitleText(lang)}</span>
            <span className="subtitle-line" aria-hidden="true">
              {before}
            </span>
            <span className="phrases" aria-hidden="true">
              {verbs.map((verb, i) => (
                <span
                  key={verb}
                  className={`phrase ${i === phrase ? "active" : i === (phrase + verbs.length - 1) % verbs.length ? "previous" : ""}`}
                >
                  <em>{verb}</em>
                  {after}
                </span>
              ))}
            </span>
            <span className="static-phrase" aria-hidden="true">
              <em>{new Intl.ListFormat(lang).format(verbs)}</em>
              {after}
            </span>
          </p>
          <div className="hero-command">
            <Command value={helloCommand} />
            <TerminalLink href="#cli">{copy.seeExample}</TerminalLink>
          </div>
          <p className="micro planned">{copy.proposed}</p>
        </div>
        <span aria-hidden="true" className="cross cross-l">
          +
        </span>
        <span aria-hidden="true" className="cross cross-r">
          +
        </span>
        <div className="signal-meta" aria-hidden="true">
          <span>FIG.01 / PACKET LOOM</span>
          <span ref={status}>[ AMBIENT ]</span>
        </div>
        <div className="hero-footer">
          <span>
            <em>▪</em> OUTCOME FIRST
          </span>
          <TerminalLink href="#cli">{copy.seeExample}</TerminalLink>
          <div className="hero-actions">
            <button
              type="button"
              disabled={!available}
              aria-pressed={manual}
              onClick={() => setManual((v) => !v)}
            >
              [ {manual ? (zh ? "释放" : "release") : zh ? "聚合" : "assemble"}{" "}
              ]
            </button>
            <button
              className="motion-toggle"
              type="button"
              aria-pressed={paused}
              onClick={toggle}
            >
              [{" "}
              {paused
                ? zh
                  ? "继续动效"
                  : "resume motion"
                : zh
                  ? "暂停动效"
                  : "pause motion"}{" "}
              ]
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
