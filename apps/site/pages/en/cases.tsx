import CaseIndex from "../../src/cases/CaseIndex.tsx";
import { caseCopy } from "../../content/cases.ts";

export const frontmatter = {
  pageType: "custom",
  title: `${caseCopy.en.indexTitle} · Intloom`,
};

export default function Cases() {
  return <CaseIndex items={__CASE_SUMMARIES__} />;
}
