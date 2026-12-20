export const providerManagement = {
  applyTo: "Apply to",
  use: "g Use",
  enabled: "m Enabled",
  search: "Find a connection by name, template or ID",
  builtin: "Built-in",
  manual: "Manual",
  extra: (count: number) => `+${count} manual`,
  direct: "Direct references",
  inherited: "Inherited here",
  none: "None found here",
  checked: (areas: string) =>
    `Checked only ${areas}. Other locations were not checked.`,
  unchanged:
    "References will stay in place. Repair or replace any that stop working.",
  target:
    "Change the connection target? All uses of this connection may need reauthorization.",
  readonly: "Read only. Sync this account before editing.",
  filter: "f Filter",
  referenced: "Referenced",
  window: "Context",
  subset: "New catalog models will no longer be enabled automatically.",
  disabled: "Disable",
  empty: "No models will be enabled.",
  discarded: "Remove custom model details",
};
