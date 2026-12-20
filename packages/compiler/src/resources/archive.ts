const rootExclusions = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
]);

// npm applies its default exclusions recursively and matches names without case.
const exclusions = new Set([
  ".npmignore",
  ".gitignore",
  ".npmrc",
  ".git",
  ".svn",
  ".hg",
  "cvs",
  ".ds_store",
  ".lock-wscript",
  "npm-debug.log",
  "node_modules",
  "archived-packages",
]);

export function excludedFromArchive(path: string): boolean {
  const local = path.toLowerCase();
  return (
    rootExclusions.has(local) ||
    /(^|\/)build\/config\.gypi$/.test(local) ||
    local
      .split("/")
      .some(
        (part) =>
          exclusions.has(part) ||
          part.startsWith(".wafpickle-") ||
          part.startsWith("._") ||
          part.endsWith(".orig") ||
          (part.startsWith(".") && part.endsWith(".swp")),
      )
  );
}
