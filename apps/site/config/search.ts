import type { PageIndexInfo } from "@rspress/core";
import { catalogCopy, catalogText } from "../content/catalog.ts";
import {
  cliRelease,
  cliExample,
  featureCaption,
  helloCommand,
  homeCopy,
  installTools,
  subtitleText,
} from "../content/home.ts";
import type { LoomListing } from "./catalog.ts";

type Section = [id: string, title: string, content: string];

export function indexSitePages(pages: PageIndexInfo[], catalog: LoomListing[]) {
  for (const page of pages) {
    const lang = page.lang === "zh" ? "zh" : "en";
    const home = lang === "zh" ? "/zh/" : "/";
    const copy = homeCopy[lang];
    let sections: Section[];
    if (page.routePath === home) {
      page.title = "Intloom";
      sections = [
        [
          "main",
          copy.headline,
          [
            copy.availability,
            subtitleText(lang),
            copy.heroHint,
            helloCommand,
            ...copy.signature,
            ...copy.ticker,
          ].join(" "),
        ],
        [
          "principle",
          copy.principleLabel,
          [
            copy.principleMeta,
            ...copy.principleHeading,
            copy.principleNote,
            ...copy.principles.flatMap(({ label, body }) => [label, body]),
          ].join(" "),
        ],
        [
          "features",
          copy.featuresLabel,
          `${copy.featuresMeta} ${copy.featureHeading} ${copy.featureIntro}`,
        ],
        ...copy.features.map<Section>((feature) => [
          feature.id,
          featureCaption(feature),
          `${feature.title.join("")} ${feature.body} ${feature.benefit}`,
        ]),
        ["relationship", copy.relationship.join(" "), ""],
        [
          "cli",
          copy.cliLabel,
          [
            copy.cliTitle,
            copy.cliIntro,
            cliRelease,
            copy.cliInstall,
            copy.cliInstallNote,
            ...installTools.map((tool) => tool.install),
            copy.cliPreview.interactive,
            copy.cliModes.interactive,
            copy.cliPreview.command,
            copy.cliModes.command,
            copy.cliPreview.workspaceHint,
            copy.cliPreview.shellHint,
            copy.cliPreview.shellNote,
            cliExample.name,
            cliExample.run.join(" "),
            cliExample.result,
          ].join(" "),
        ],
        [
          "client",
          "Intloom Studio",
          [
            copy.studio.label,
            copy.studio.status,
            copy.studio.lead,
            copy.studio.intro,
          ].join(" "),
        ],
        [
          "faq",
          copy.faqLabel,
          [...copy.faqHeading, copy.faqIntro, copy.faqGuide].join(" "),
        ],
        ...copy.faq.map<Section>((item) => [
          item.id,
          item.question,
          item.answer.join(" "),
        ]),
      ];
    } else if (page.routePath === `${home}looms`) {
      page.title = catalogCopy[lang].title;
      sections = catalog.map((item) => [
        item.id,
        item.title,
        catalogText(item, lang),
      ]);
    } else {
      // Rspress includes explicit Markdown IDs in snippets. Removing them
      // shifts the starting offset of every subsequent heading.
      const { content, toc } = page;
      if (!content.includes(" {#")) continue;
      page.content = content.slice(0, toc[0]?.charIndex);
      for (const [i, section] of toc.entries()) {
        const block = content.slice(section.charIndex, toc[i + 1]?.charIndex);
        section.charIndex = page.content.length;
        section.text = section.text.replaceAll("`", "");
        page.content += block.replace(` {#${section.id}}`, "");
      }
      continue;
    }
    page.content = "";
    page.toc = sections.map(([id, text, body]) => {
      const charIndex = page.content.length;
      page.content += `${text} ${body}\n\n`;
      return { id, text, depth: 2, charIndex };
    });
  }
}
