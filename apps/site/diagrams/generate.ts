import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { architecture } from "./architecture.ts";
import { delivery } from "./delivery.ts";
import { drawing } from "./drawing.ts";
import { execution } from "./execution.ts";
import { interaction } from "./interaction.ts";
import { loading } from "./loading.ts";
import { models } from "./models.ts";
import { records } from "./records.ts";
import { recovery } from "./recovery.ts";
import { review, survey } from "./review.ts";

const articles = {
  "loom/parts": survey,
  "develop/execution": review,
  "internals/architecture": architecture,
  "internals/loading": loading,
  "internals/execution": execution,
  "internals/interaction": interaction,
  "internals/models": models,
  "internals/records": records,
  "internals/delivery": delivery,
  "internals/recovery": recovery,
};

// The sidebar reappears above 768px, narrowing the article again until 980px.
const narrow = "(max-width: 679px), (min-width: 769px) and (max-width: 979px)";

export function* diagrams() {
  for (const lang of ["en", "zh"] as const) {
    const docs = new URL(
      lang === "zh" ? "../i18n/zh/docs/" : "../../../docs/",
      import.meta.url,
    );
    for (const [article, render] of Object.entries(articles)) {
      const name = article.replaceAll("/", "-");
      const directory = posix.relative(posix.dirname(article), "diagrams");
      const wide = { filename: `${name}.svg`, ...render(drawing(lang, false)) };
      const compact = {
        filename: `${name}-compact.svg`,
        ...render(drawing(lang, true)),
      };
      const figure = `<figure class="docs-diagram">
  <picture>
    <source media="${narrow}" srcset="${directory}/${compact.filename}" width="${compact.width}" height="${compact.height}" />
    <img src="${directory}/${wide.filename}" width="${wide.width}" height="${wide.height}" alt="${wide.alt}" />
  </picture>
</figure>`;
      yield { lang, article, docs, figure, files: [wide, compact] };
    }
  }
}

if (import.meta.main) {
  for (const { docs, article, figure, files } of diagrams()) {
    const page = new URL(`${article}.md`, docs);
    const markdown = readFileSync(page, "utf8");
    const block = /<figure class="docs-diagram">[\s\S]*?<\/figure>/;
    if (!block.test(markdown)) throw new Error(`Missing diagram in ${page}`);
    const updated = markdown.replace(block, () => figure);
    if (updated !== markdown) writeFileSync(page, updated);
    const directory = new URL("diagrams/", docs);
    mkdirSync(directory, { recursive: true });
    for (const { filename, source } of files)
      writeFileSync(new URL(filename, directory), source);
  }
}
