import type { CaseStudy, CaseSummary } from "../config/cases.ts";

export function summarizeCase(study: CaseStudy): CaseSummary {
  const {
    id,
    loomId,
    loomTitle,
    currentVersion,
    version,
    title,
    summary,
    scope,
    featuredStage,
  } = study;
  const scenario = study.scenarios.find((s) =>
    s.stages.some((stage) => stage.id === featuredStage),
  );
  return {
    id,
    loomId,
    loomTitle,
    currentVersion,
    version,
    title,
    summary,
    scope,
    featuredStage,
    featured: study.results.find((row) => row.featured),
    featuredStep: scenario
      ? scenario.stages.findIndex((s) => s.id === featuredStage) + 1
      : undefined,
  };
}
