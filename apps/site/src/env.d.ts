declare module "*.css";
declare module "*.module.css" {
  const styles: Readonly<Record<string, string>>;
  export default styles;
}
declare module "*.svg" {
  const url: string;
  export default url;
}
declare module "*.yaml" {
  const entries: import("../config/catalog.ts").LoomListing[];
  export default entries;
}
declare const __CASE_SUMMARIES__: import("../config/cases.ts").CaseSummary[];
