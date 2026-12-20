export const cliName = process.env.INTLOOM_CLI_NAME ?? "intloom";

export function quote(word: string) {
  return /^[\w@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`;
}

export function commandLine(dataDir: string | undefined, ...args: string[]) {
  if (dataDir) args.push("--data-dir", dataDir);
  return [cliName, ...args.map(quote)].join(" ");
}
