import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const launcher = new URL("../launcher/", import.meta.url);
const metadata = JSON.parse(
  readFileSync(new URL("package.json", launcher), "utf8"),
);
const destination = process.argv[2];
mkdirSync(join(destination, "dist"), { recursive: true });
writeFileSync(
  join(destination, "package.json"),
  `${JSON.stringify(metadata, null, 2)}\n`,
);
copyFileSync(new URL("../LICENSE", launcher), join(destination, "LICENSE"));
copyFileSync(new URL("README.md", launcher), join(destination, "README.md"));
writeFileSync(
  join(destination, "dist/bin.js"),
  readFileSync(new URL("bin.js", launcher)),
  { mode: 0o755 },
);
