import type { PageIndexInfo } from "@rspress/core";
import { catalogCopy, catalogText } from "../content/catalog.ts";
import { caseCopy, showCaseLinks } from "../content/cases.ts";
import type { CaseStudy } from "./cases.ts";
import {
  cliRelease,
  cliExample,
  featureCaption,
  helloCommand,
  homeCopy,
  installTools,
  skillCommand,
  subtitleText,
} from "../content/home.ts";
import type { LoomListing } from "./catalog.ts";

type Section = [id: string, title: string, content: string];

export function indexSitePages(
  pages: PageIndexInfo[],
  catalog: LoomListing[],
  studies: CaseStudy[],
) {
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
          "loom-develop",
          copy.develop.title.join(""),
          [
            copy.develop.label,
            copy.develop.intro,
            skillCommand,
            copy.develop.hint,
            copy.develop.prompt.join(" "),
            copy.develop.guide,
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
    } else if (page.routePath === `${home}cases`) {
      page.frontmatter.search = showCaseLinks;
      page.title = caseCopy[lang].indexTitle;
      sections = studies.map((study) => [
        study.id,
        study.title[lang],
        `${study.loomTitle} ${study.version} ${study.summary[lang]}`,
      ]);
    } else if (page.routePath.startsWith(`${home}cases/`)) {
      page.frontmatter.search = showCaseLinks;
      const study = studies.find(
        (s) => page.routePath === `${home}cases/${s.id}`,
      );
      if (!study) throw new Error(`Unknown case route: ${page.routePath}`);
      page.title = study.title[lang];
      sections = [
        ["start", study.loomTitle, `${study.intro[lang]} ${study.scope[lang]}`],
        ...study.scenarios.map<Section>((scenario) => [
          `start--${scenario.id}`,
          `${scenario.name[lang]} · ${caseCopy[lang].startingPoint}`,
          [
            scenario.context[lang],
            ...(scenario.questions ?? []).map((q) => q[lang]),
          ].join(" "),
        ]),
        [
          "method",
          caseCopy[lang].testConditions,
          study.conditions.summary[lang],
        ],
        ...study.scenarios.flatMap((scenario) =>
          scenario.stages.map<Section>((step) => [
            step.id,
            `${scenario.name[lang]} · ${step.title[lang]}`,
            [step.input[lang], step.plain[lang], step.loom[lang]].join(" "),
          ]),
        ),
        [
          "findings",
          caseCopy[lang].results,
          study.results.map((row) => row.label[lang]).join(" "),
        ],
        ...study.scenarios.flatMap((scenario) =>
          scenario.conclusion.map<Section>((option, i) => [
            `criteria--${scenario.id}--${i}`,
            `${scenario.name[lang]} · ${option.label[lang]}`,
            `${study.closingTitle[lang]} ${option.text[lang]}`,
          ]),
        ),
      ];
    } else {
      // Rspress strips inline code delimiters from the body but keeps them in headings.
      for (const section of page.toc)
        section.text = section.text.replaceAll("`", "");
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
