import type { ReactNode } from "react";
import styles from "./section-label.module.css";
export function SectionLabel({
  number,
  meta,
  children,
}: {
  number: string;
  meta: string;
  children: ReactNode;
}) {
  return (
    <div className={styles["section-label"]}>
      <span>{number} /</span>
      <span>{children}</span>
      <span>{meta}</span>
    </div>
  );
}
