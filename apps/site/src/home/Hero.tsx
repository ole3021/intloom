import { useEffect, useRef, useState } from "react";
import { IconTools } from "@tabler/icons-react";
import kernelPackage from "../../../../packages/kernel/package.json";
import { helloCommand, homeCopy, subtitleText } from "../../content/home.ts";
import { useSiteLanguage } from "../site.ts";
import { MotionToggle, useMotionControl } from "../motion/motion-provider.tsx";
import { Command } from "./Command.tsx";
import { mountPacketLoom } from "./packet-loom.ts";

export function Hero() {
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  const copy = homeCopy[lang];
  const { verbs, firstLineRest, secondLine } = copy.subtitle;
  const [phrase, setPhrase] = useState(0);
  const { paused } = useMotionControl();
  const hero = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const subtitle = useRef<HTMLParagraphElement>(null);
  const renderer = useRef<ReturnType<typeof mountPacketLoom>>(undefined);
  useEffect(() => {
    if (!hero.current || !canvas.current || !subtitle.current) return;
    renderer.current = mountPacketLoom(
      hero.current,
      canvas.current,
      subtitle.current,
      () => setPhrase((i) => (i + 1) % verbs.length),
    );
    return () => renderer.current?.dispose();
  }, [verbs.length]);
  useEffect(() => renderer.current?.setPaused(paused), [paused]);
  return (
    <>
      <div className="notice">
        <span>
          <IconTools size={14} aria-hidden="true" />
          {zh
            ? "开发中，尚不适合生产环境。"
            : "In development. Not ready for production."}
        </span>
        <span className="dev-status">STATUS / PREVIEW</span>
      </div>
      <section className="hero" ref={hero} aria-labelledby="hero-heading">
        <canvas ref={canvas} aria-hidden="true" tabIndex={-1} />
        <div className="veil" />
        <div className="hero-content">
          <div className="hero-meta" aria-hidden="true">
            <i className="hatch" />
            <span>[ INTENT → OUTCOME ]</span>
          </div>
          <h1 id="hero-heading">
            {zh
              ? copy.headline
                  .split(/(?<=，)/)
                  .map((part) => <span key={part}>{part}</span>)
              : copy.headline}
            <span className="sr-only">
              {zh ? "" : " "}
              {subtitleText(lang)}
            </span>
          </h1>
          <p className="hero-subtitle" ref={subtitle} aria-hidden="true">
            <em className="static-phrase">
              {new Intl.ListFormat(lang).format(verbs)}
            </em>
            <span className="phrases">
              {verbs.map((verb, i) => (
                <em
                  key={verb}
                  className={`phrase ${i === phrase ? "active" : i === (phrase + verbs.length - 1) % verbs.length ? "previous" : ""}`}
                >
                  {verb}
                </em>
              ))}
            </span>
            <span className="phrase-common">{firstLineRest}</span>
            <span className="phrase-ending square-stop">
              {secondLine.replace(/[.。]$/, "")}
            </span>
          </p>
          <div className="hero-command">
            <p>{copy.heroHint}</p>
            <Command value={helloCommand} />
          </div>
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
            Kernel <span className="sr-only">{zh ? "版本 " : "Version "}</span>
            {kernelPackage.version}
          </span>
          <MotionToggle />
        </div>
      </section>
    </>
  );
}
