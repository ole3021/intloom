import { IconActivity, IconLibrary, IconFileText } from "@tabler/icons-react";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { useEffect, useRef, useState } from "react";
import type { HomeCopy } from "../../content/home.ts";
import { useMotionControl } from "../motion/motion-provider.tsx";
import { SectionLabel } from "../components/section-label.tsx";
import logo from "../../assets/logo.svg";
import styles from "./studio.module.css";

const icons = [IconLibrary, IconActivity, IconFileText] as const;

export function StudioPreview({ copy }: { copy: HomeCopy }) {
  const zh = useSiteLanguage() === "zh";
  const [scene, setScene] = useState(0);
  const [visible, setVisible] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const { paused } = useMotionControl();
  useEffect(() => {
    if (!frame.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.4 },
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || paused) return;
    const timer = setInterval(() => {
      if (!document.hidden && !frame.current?.contains(document.activeElement))
        setScene((current) => (current + 1) % icons.length);
    }, 4200);
    return () => clearInterval(timer);
  }, [visible, paused]);
  const Icon = icons[scene] ?? IconLibrary;
  return (
    <section id="client" className="chapter">
      <SectionLabel number="06" meta="[ EXECUTION ENVIRONMENTS ]">
        {copy.studioLabel}
      </SectionLabel>
      <div className="section-body author">
        <div className={styles.introduction}>
          <h2>
            Intloom <em>Studio.</em>
          </h2>
          <p>{copy.studioIntro}</p>
          <div className="textlinks">
            <TerminalLink href="https://github.com/ole3021/intloom/releases">
              {zh ? "项目发布记录" : "Project releases"}
            </TerminalLink>
          </div>
        </div>
        <figure ref={frame} className={styles.preview}>
          <figcaption className={styles.titlebar}>
            <img src={logo} alt="" />
            {copy.studioDemo}
          </figcaption>
          <div className={styles.workspace} id="studio-scene">
            <div className={styles.scene} key={scene}>
              <h3>
                <Icon size={20} />
                {copy.sceneTitles[scene]}
              </h3>
              <div className={scene === 2 ? styles.paper : styles.selected}>
                {copy.sceneText[scene]}
                {scene === 1 && <span className={styles.progress} />}
              </div>
            </div>
          </div>
          <fieldset className={styles.steps} aria-label={copy.studioDemo}>
            {copy.scenes.map((label, i) => {
              const SceneIcon = icons[i] ?? IconLibrary;
              return (
                <button
                  type="button"
                  key={label}
                  aria-pressed={i === scene}
                  aria-controls="studio-scene"
                  onClick={() => setScene(i)}
                >
                  <SceneIcon size={16} />
                  {label}
                </button>
              );
            })}
          </fieldset>
        </figure>
      </div>
    </section>
  );
}
