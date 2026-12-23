import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { packTar } from "modern-tar";
import { parse } from "yaml";
import { z } from "zod";
import { repository, skillDirectory } from "./docs.ts";

const directory = resolve(repository, skillDirectory);
const entry = "SKILL.md";
function readSource(name: string) {
  const from = resolve(directory, name);
  return { name, from, body: readFileSync(from, "utf8") };
}
const skill = readSource(entry);
const files = [
  skill,
  ...globSync("references/*.md", { cwd: directory }).sort().map(readSource),
];
const metadata = z
  .object({ name: z.literal("loom-develop"), description: z.string().min(1) })
  .parse(parse(skill.body.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? ""));

// The index and the download must use the exact same compressed bytes.
const archive = packTar(
  files.map(({ name, body }) => ({
    header: { name, size: Buffer.byteLength(body), mtime: new Date(0) },
    body,
  })),
).then((tar) => gzipSync(tar));
const download = `${skillDirectory}.tar.gz`;

export const skillAssets = [
  ...files.map(({ name, from, body }) => ({
    from,
    to: name === entry ? name : `${skillDirectory}/${name}`,
    transform: () =>
      body.replace(
        /\]\(((?:references\/)?[\w-]+\.md(?:#[^)]+)?)\)/g,
        (_, href) =>
          `](${new URL(href, `https://intloom.ai/${skillDirectory}/${name}`)})`,
      ),
  })),
  { from: skill.from, to: download, transform: () => archive },
  {
    from: skill.from,
    to: ".well-known/agent-skills/index.json",
    async transform() {
      const digest = createHash("sha256")
        .update(await archive)
        .digest("hex");
      return JSON.stringify({
        $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        skills: [
          {
            ...metadata,
            type: "archive",
            url: `/${download}`,
            digest: `sha256:${digest}`,
          },
        ],
      });
    },
  },
];
