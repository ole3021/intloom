export const helloCommand = "npx intloom run @intloom/hello-loom";

export const homeCopy = {
  en: {
    headline: "An AI-native framework for",
    signature: ["Expert-level AI capabilities.", "Without the complexity."],
    ticker: [
      "Package & reuse",
      "Flexible execution",
      "Defined outcomes",
      "Traceable runs",
    ],
    subtitle: {
      phrases: [
        ["packaging", " reusable", " agent capabilities"],
        ["running", " packaged", " expert-level agents"],
        ["observing", " agent runs", " with control"],
      ],
      punctuation: ".",
    },
    proposed: "Planned CLI command · not available yet",
    seeExample: "Meet your first Loom",
    docs: "Read the docs",
    looms: "Explore Looms",
    principleLabel: "Design principles",
    principles: [
      "Outcome-driven.",
      "Reliable by design.",
      "Observable by default.",
      "Simple to develop.",
    ],
    principleNote:
      "A Loom starts with what someone needs to receive. Meeting Notes, for example, delivers a Markdown file only after the draft passes review.",
    featuresLabel: "Inside a Loom",
    featureHeading: "More than an agent. A complete executable capability.",
    featureIntro:
      "Choose Code, Agent or Workflow as the entry. Give the task the amount of structure its outcome requires.",
    features: [
      {
        label: "Composition",
        short: "Compose",
        title: "Give each part a job.",
        body: "Trip Planner lets an Agent shape the itinerary. A packaged Skill supplies planning guidance, and a Code tool reads the relevant pace notes.",
        flow: "Travel request → planning guidance → itinerary",
      },
      {
        label: "Workflow",
        short: "Guide",
        title: "Put review before delivery.",
        body: "Meeting Notes drafts the minutes, reviews them, and can revise once. The workflow only sends an approved draft to the file-writing step.",
        flow: "Draft → review → deliver, or revise once",
      },
      {
        label: "Outcomes",
        short: "Verify",
        title: "Describe what the user receives.",
        body: "A useful meeting result includes highlights and a readable minutes file. A declined draft ends the run with an explanation.",
        flow: "Approved minutes → Markdown file + highlights",
      },
      {
        label: "Run history",
        short: "Trace",
        title: "See how a result was produced.",
        body: "The Kernel records the run, the steps it took, and individual Code and Agent executions. A developer can trace a delivered file back to its run.",
        flow: "RUN → Step → EXE → recorded result",
      },
      {
        label: "Reuse",
        short: "Reuse",
        title: "Run one version on new inputs.",
        body: "The same Hello Loom accepts a different nickname on each run. Its Code entry returns a personal greeting without a model key.",
        flow: "One package → independent runs → personal greetings",
      },
    ],
    cliLabel: "Intloom CLI",
    cliTitle: ["Meet your", "first Loom."],
    cliIntro:
      "Build the author CLI from this checkout. Try a nickname in the browser simulation below to preview a Hello Loom result.",
    authorCommands: "Author commands in 0.6.0",
    checkHint: "Validate a Loom project.",
    buildHint: "Build the package in dist/.",
    input: "Sample input",
    output: "Sample output",
    sample:
      "Good morning, Ada!\nLocal time: Nov 29, 2026, 9:41 AM (Asia/Shanghai)\nWeather: Shanghai · Clear · 18 °C",
    helloGuide: "Hello Loom guide",
    studioLabel: "Desktop",
    studioIntro:
      "Studio is the desktop interface under development. This preview illustrates how a meeting transcript could become reviewed minutes. Kernel integration is planned.",
    studioDemo: "Studio concept preview",
    scenes: ["Library", "Run history", "Result"],
    sceneTitles: ["Meeting Notes", "Review minutes", "Reviewed minutes"],
    sceneText: [
      "Input · meeting transcript",
      "Draft → review → save",
      "Decision · Pilot with 10% of accounts.",
    ],
    authorLabel: "Create a Loom",
    authorHeading: ["Build a Loom for", "a task you know."],
    authorBody:
      "Start with a real input and the result you want. Use Code for a defined operation, an Agent for judgment, and a Workflow when steps must follow a rule.",
    authorPrompt: "What should your Loom deliver?",
    authorGuide: "Read the authoring guide",
    agentGuide: "Open the coding agent skill",
    closing: ["Expertise.", "Executable."],
    principleHeading: [
      "Agents bring",
      "intelligence.",
      "Looms deliver",
      "results.",
    ],
    catalogHeading: "Expertise you can reuse.",
  },
  zh: {
    headline: "一个 AI 原生框架，让你可以",
    signature: ["轻松使用专业级 AI 能力，", "无需复杂操作。"],
    ticker: ["封装与复用", "灵活执行", "明确交付", "运行可追溯"],
    subtitle: {
      phrases: [
        ["封装", "可复用的", " Agent 能力"],
        ["运行", "已封装的", "专家级 Agent"],
        ["观察", "并掌控", " Agent 的执行过程"],
      ],
      punctuation: "。",
    },
    proposed: "规划中的 CLI 命令 · 尚未开放",
    seeExample: "查看 Hello Loom 示例",
    docs: "阅读文档（英文）",
    looms: "浏览 Loom 目录",
    principleLabel: "设计原则",
    principles: ["结果驱动、", "原生可靠、", "默认透明、", "开发简洁。"],
    principleNote:
      "定义一个 Loom，从使用者要收到什么开始。例如，Meeting Notes 只有在草稿通过复核后，才会交付 Markdown 会议纪要。",
    featuresLabel: "Loom 的构成",
    featureHeading: "一个 Loom 如何完成任务？",
    featureIntro:
      "Code、Agent 和 Workflow 都能作为入口。业务结果需要怎样的保证，就为任务定义怎样的执行关系。",
    features: [
      {
        label: "能力组合",
        short: "组合",
        title: "让每一部分各司其职。",
        body: "Trip Planner 由 Agent 安排行程，包内的 Skill 提供规划方法，Code 工具按需读取对应节奏的旅行建议。",
        flow: "旅行需求 → 规划建议 → 行程",
      },
      {
        label: "流程约束",
        short: "流程",
        title: "把复核放在交付之前。",
        body: "Meeting Notes 先拟稿，再复核，必要时修订一次。只有通过复核的草稿才进入文件写入步骤。",
        flow: "起草 → 复核 → 交付，或修订一次",
      },
      {
        label: "结果交付",
        short: "结果",
        title: "说清使用者会拿到什么。",
        body: "通过复核后，使用者会拿到会议要点和可阅读的纪要文件。草稿未通过时，运行会返回原因。",
        flow: "通过复核的纪要 → Markdown 文件 + 要点",
      },
      {
        label: "执行记录",
        short: "记录",
        title: "追踪一份结果的来历。",
        body: "Kernel 记录每次运行、走过的步骤，以及实际发生的 Code 和 Agent 调用。开发者可以从交付文件追溯到对应运行。",
        flow: "RUN → Step → EXE → 结果记录",
      },
      {
        label: "能力复用",
        short: "复用",
        title: "同一版本可以接收不同输入。",
        body: "每次运行 Hello Loom 都可以使用不同昵称。这个 Code 入口按昵称生成问候，无需模型密钥。",
        flow: "同一个包 → 独立运行 → 个性化问候",
      },
    ],
    cliLabel: "Intloom CLI",
    cliTitle: ["认识你的", "第一个 Loom。"],
    cliIntro:
      "从当前仓库构建作者 CLI。在下方浏览器模拟中输入昵称，预览 Hello Loom 的结果。",
    authorCommands: "0.6.0 已支持的开发命令",
    checkHint: "校验 Loom 项目。",
    buildHint: "构建 Loom 包并写入 dist/。",
    input: "示例输入",
    output: "输出节选",
    sample:
      "早上好，Ada！\n本地时间：2026年11月29日 09:41（Asia/Shanghai）\n天气：上海 · 晴 · 18 °C",
    helloGuide: "阅读 Hello Loom 指南（英文）",
    studioLabel: "桌面端",
    studioIntro:
      "Studio 桌面界面正在开发中。下方演示展示从会议原文到纪要的界面设想，Kernel 接入仍在规划中。",
    studioDemo: "Studio 界面演示",
    scenes: ["Loom 库", "运行记录", "结果"],
    sceneTitles: ["Meeting Notes", "复核纪要", "已复核的纪要"],
    sceneText: [
      "输入 · 会议原文",
      "起草 → 复核 → 保存",
      "决定 · 先向 10% 的账户试点。",
    ],
    authorLabel: "创建 Loom",
    authorHeading: ["把熟悉的任务", "写成一个 Loom。"],
    authorBody:
      "从一个真实输入和期望结果开始。用 Code 表达明确的操作，用 Agent 处理判断，需要保证先后关系时再引入 Workflow。",
    authorPrompt: "你的 Loom 要交付什么？",
    authorGuide: "阅读作者指南（英文）",
    agentGuide: "查看编码 Agent 的 Skill（英文）",
    closing: ["专业能力，", "即可执行。"],
    principleHeading: ["Agent 提供", "智能判断。", "Loom 交付", "实际结果。"],
    catalogHeading: "可以复用的专业能力。",
  },
} as const;

export type HomeCopy = (typeof homeCopy)[keyof typeof homeCopy];

export function subtitleText(lang: keyof typeof homeCopy) {
  const { phrases, punctuation } = homeCopy[lang].subtitle;
  const endings = phrases.map((phrase) => phrase.join(""));
  return endings.join(lang === "en" ? "; " : "；") + punctuation;
}
