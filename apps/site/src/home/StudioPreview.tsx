import logo from "../../assets/logo.svg";
import type { HomeCopy } from "../../content/home.ts";
import { SectionLabel } from "../components/section-label.tsx";
import styles from "./studio.module.css";

export function StudioPreview({ studio }: { studio: HomeCopy["studio"] }) {
  return (
    <section id="client" className="chapter" aria-labelledby="studio-title">
      <SectionLabel number="04" meta="APP">
        {studio.label}
      </SectionLabel>
      <div className={`section-body ${styles.studio}`}>
        <div>
          <div className={styles.title}>
            <h2 id="studio-title">
              Intloom <em className="square-stop">Studio</em>
            </h2>
            <span>{studio.status}</span>
          </div>
          <p className={styles.lead}>{studio.lead}</p>
          <p>{studio.intro}</p>
        </div>
        <div id="studio-scene" className={styles.splash} aria-hidden="true">
          <img src={logo} alt="" />
          <span className={styles.loader} />
        </div>
      </div>
    </section>
  );
}
