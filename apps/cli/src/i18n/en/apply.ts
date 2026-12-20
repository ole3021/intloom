export const apply = {
  title: (model: string) => `Use ${model} for…`,
  scope: "Save to",
  targets: { global: "Global", loom: "This Loom", project: "This project" },
  switch: "Enter to switch to global settings",
  shared: "Also applies to other Looms and projects without overrides.",
  project:
    "Affects every Loom in this project. Each machine needs a local connection with this instance ID.",
  blocked: "Local override · switch back or restore inheritance",
  current: "Already in use",
  keep: "Keep",
  unchanged: "Select a change or go back",
  changed: "Settings changed. Review the updated choices and select again.",
  confirm: "Confirm changes",
  short: (count: number) => `s Apply (${count})`,
  action: (count: number, more: boolean, confirm: boolean) =>
    `s Apply to ${count} ${count === 1 ? "purpose" : "purposes"}${confirm ? " · Review" : more ? " and continue" : " and return"}`,
  saved: (list: string, target: string) => `Applied to ${list} · ${target}`,
  separator: ", ",
};
