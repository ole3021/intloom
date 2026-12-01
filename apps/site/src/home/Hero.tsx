import { useEffect, useRef, useState } from "react";
import { IconTools } from "@tabler/icons-react";
import kernelPackage from "../../../../packages/kernel/package.json";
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
  const { phrases, punctuation } = copy.subtitle;
  const [phrase, setPhrase] = useState(0);
  const { paused } = useMotionControl();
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
      () => setPhrase((i) => (i + 1) % phrases.length),
    );
    return () => renderer.current?.dispose();
  }, [phrases.length]);
  useEffect(() => renderer.current?.setPaused(paused), [paused]);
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
          <div className="hero-meta" aria-hidden="true">
            <i className="hatch" />
            <span>[ INTENT → OUTCOME ]</span>
          </div>
          <h1 id="hero-heading">{copy.headline}</h1>
          <p className="hero-subtitle" ref={subtitle}>
            <span className="sr-only">{subtitleText(lang)}</span>
            <span className="phrases" aria-hidden="true">
              {phrases.map(([verb, firstLineRest, secondLine], i) => (
                <span
                  key={verb}
                  className={`phrase ${i === phrase ? "active" : i === (phrase + phrases.length - 1) % phrases.length ? "previous" : ""}`}
                >
                  <em>{verb}</em>
                  {firstLineRest}
                  <span className="phrase-ending">
                    {secondLine}
                    {punctuation}
                  </span>
                </span>
              ))}
            </span>
          </p>
          <div className="hero-command">
            <TerminalLink href="#cli">{copy.seeExample}</TerminalLink>
            <Command value={helloCommand} />
          </div>
          <p className="micro planned">{copy.proposed}</p>
          <p className="hero-signature">
            {copy.signature[0]} <br />
            {copy.signature[1]}
          </p>
        </div>
        <span aria-hidden="true" className="cross cross-l">
          +
        </span>
        <span aria-hidden="true" className="cross cross-r">
          +
        </span>
        <div className="signal-meta">
          <span>
            <span aria-hidden="true">
              <span className="accent">▪</span> FIG.01 /{" "}
            </span>
            <span className="sr-only">{zh ? "版本 " : "Version "}</span>
            {kernelPackage.version}
          </span>
          <span ref={status} aria-hidden="true">
            [ AMBIENT ]
          </span>
        </div>
      </section>
    </>
  );
}
