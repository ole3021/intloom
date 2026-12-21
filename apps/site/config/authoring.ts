import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { packTar } from "modern-tar";
import { repository } from "./docs.ts";

const directory = resolve(repository, "docs/loom-authoring");
// CI builds before release tags exist. Local builds use a verified published tag.
const commit = process.env.GITHUB_SHA;
export const authoringRef =
  commit && /^[0-9a-f]{40}$/.test(commit) ? commit : "intloom@0.7.1";
const release = `https://github.com/ole3021/intloom/blob/${authoringRef}/docs/loom-authoring/`;

// Only the Skill and its references travel together. Links outside the folder
// must still work after extraction or attachment to a conversation.
function portable(file: string, text: string) {
  return text.replace(/\]\((\.\.\/[^)]+)\)/g, (_, href: string) => {
    const target = new URL(href, release + file);
    if (target.hash) {
      // GitHub includes Rspress's {#id} in the heading text when making a slug.
      const document = href.slice(0, href.indexOf("#"));
      const path = resolve(directory, file, "..", document);
      const titles = readFileSync(path, "utf8").match(/(?<=^#+ ).+$/gm);
      const title = titles?.find((name) => name.endsWith(` {${target.hash}}`));
      if (title)
        target.hash = title
          .toLowerCase()
          .replace(/[^\w -]/g, "")
          .replaceAll(" ", "-");
    }
    return `](${target})`;
  });
}

function sources(input: Buffer) {
  const skill = portable("SKILL.md", input.toString());
  const files = new Set(skill.match(/(?<=\]\()references\/[\w-]+\.md(?=\))/g));
  const references = Array.from(files, (file) => ({
    file,
    text: portable(file, readFileSync(resolve(directory, file), "utf8")),
  }));
  return { skill, references };
}

function markdown(input: Buffer) {
  const { skill, references } = sources(input);
  const anchors = new Map<string, string>();
  const sections = references.map(({ file, text }) => {
    const title = text.match(/^# (.+)$/m)?.[1];
    if (!title) throw new Error(`Missing reference title: ${file}`);
    anchors.set(file, title.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
    return text.trimEnd().replace(/^(#+ )/gm, "#$1");
  });
  const intro = skill.replace(/^---\n[\s\S]*?\n---\n+/, "").trimEnd();
  return `${[intro, ...sections].join("\n\n")}\n`.replace(
    /\]\((?:references\/)?([\w-]+\.md)(#[^)]+)?\)/g,
    (_, name, hash) => {
      const anchor = anchors.get(`references/${name}`);
      if (!anchor) throw new Error(`Missing authoring reference: ${name}`);
      return `](${hash ?? `#${anchor}`})`;
    },
  );
}

async function archive(input: Buffer) {
  const { skill, references } = sources(input);
  const files = [{ file: "SKILL.md", text: skill }, ...references];
  const tar = await packTar(
    files.map(({ file, text }) => ({
      header: {
        name: `loom-authoring/${file}`,
        size: Buffer.byteLength(text),
        mtime: new Date(0),
      },
      body: text,
    })),
  );
  return gzipSync(tar);
}

const from = resolve(directory, "SKILL.md");
export const authoringDownloads = [
  { from, to: "loom-authoring.md", transform: markdown },
  { from, to: "loom-authoring.tar.gz", transform: archive },
];
