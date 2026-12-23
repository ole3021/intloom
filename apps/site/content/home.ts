import cli from "../../cli/package.json" with { type: "json" };

export const cliRelease = cli.version;
export const helloCommand = "npx intloom run @intloom/hello-loom";
export const skillCommand = "npx skills add intloom.ai";
const meetingFile = "meeting.txt";
export const cliExample = {
  name: "Meeting Notes",
  input: `/notes/${meetingFile}`,
  run: ["intloom run", "@intloom/meeting-notes", `--file ${meetingFile}`],
  runId: "bff3f795-a23c-4e3a-b608-5bd5402f34ca",
  result: "intloom result",
} as const;
export const installTools = [
  { name: "npm", install: "npm install -g intloom" },
  { name: "Bun", install: "bun add -g intloom" },
  { name: "pnpm", install: "pnpm add -g intloom" },
  { name: "Yarn Classic", install: "yarn global add intloom" },
] as const;

export const homeCopy = {
  en: {
    availability: "Install the Intloom CLI from npm.",
    headline: "An AI-native framework for",
    signature: [
      "Make expertise reusable and shareable.",
      "Bring expert-level AI capabilities within everyone’s reach.",
    ],
    ticker: [
      "Packaged Expertise",
      "Agent Autonomy",
      "Deterministic Execution",
      "Model Flexibility",
      "Traceable Execution",
      "Resumable Execution",
      "Verifiable Outcomes",
      "Reuse & Distribution",
    ],
    subtitle: {
      verbs: ["packaging", "executing", "sharing"],
      firstLineRest: " AI-powered",
      secondLine: " capabilities.",
    },
    heroHint: "Run your first Loom. No AI model setup required.",
    docs: "Read the docs",
    looms: "Explore Looms",
    principleLabel: "What is Intloom?",
    principleMeta: "BENEFITS",
    principleHeading: ["Professional-grade AI.", "Without the complexity."],
    principleNote:
      "Intloom is a general-purpose framework for running Looms. Give it the details it needs, and it uses AI reasoning and code to follow an expert’s method and deliver a clear result.",
    principles: [
      {
        id: "feature-simplicity",
        label: "Simplicity",
        body: "Provide what the task needs. No advanced AI skills required.",
      },
      {
        id: "feature-models",
        label: "Model Agnostic",
        body: "Choose a compatible model without committing to one provider or AI app.",
      },
      {
        id: "feature-history",
        label: "Governed Execution",
        body: "Intloom enforces rules and logs progress. Confirm decisions and resume eligible steps.",
      },
      {
        id: "feature-outcome",
        label: "Outcome First",
        body: "Start with a clear deliverable and the criteria it needs to meet.",
      },
    ],
    featuresLabel: "What is a Loom?",
    featuresMeta: "CAPABILITIES",
    featureHeading: "Turn expertise into a capability you can run.",
    featureIntro:
      "A Loom is a standalone package of expertise you can run, reuse and share. It brings together the methods, agents, Skills, tools, logic and delivery standards a task needs, so you can keep using and improving it.",
    features: [
      {
        id: "feature-expertise",
        label: "Expertise",
        title: ["Turn expertise into a method AI can follow."],
        body: "A Loom captures how experts work, what they know, how they make decisions and which pitfalls they watch for. AI can then apply that method to the task.",
        benefit:
          "Experts can pass on what they know, and more people can put it to use.",
      },
      {
        id: "feature-composition",
        label: "Composition",
        title: ["Combine the capabilities each task needs."],
        body: "A Loom can combine agents, Skills, tools, code and workflows. It can handle a simple task on its own or divide complex work among several agents.",
        benefit:
          "Complex tasks become easier to break down, maintain and improve.",
      },
      {
        id: "feature-input",
        label: "Interaction",
        title: ["Ask when a decision is yours to make."],
        body: "A Loom can specify what you need to provide up front, when to ask for your confirmation and how each choice affects what happens next.",
        benefit:
          "You stay in control of key decisions with less back-and-forth.",
      },
      {
        id: "feature-rules",
        label: "Rules",
        title: ["Combine AI judgment with deterministic execution."],
        body: "A Loom defines where an agent can use its judgment and where it must follow set rules. It can specify the order of steps, when to branch and what to do in each case.",
        benefit:
          "Clear rules reduce uncertainty in AI decisions and give you more control.",
      },
      {
        id: "feature-review",
        label: "Standards",
        title: ["Define what to deliver and what counts as done."],
        body: "A Loom can set the content, format and acceptance criteria for a deliverable up front. These requirements guide the work and provide a way to check the final result.",
        benefit:
          "You can verify quality against clear criteria, reducing misunderstandings and rework.",
      },
      {
        id: "feature-reuse",
        label: "Sharing",
        title: ["Package once. Reuse and share."],
        body: "A Loom bundles the method, tools, execution logic and delivery standards for a task into a standalone package. You can install it, run it repeatedly, share it and keep it up to date.",
        benefit:
          "More people can use proven methods without building them from scratch.",
      },
    ],
    relationship: [
      "A Loom packages expertise. Intloom runs it.",
      "Agents can also call Looms via the CLI.",
    ],
    cliLabel: "Intloom CLI",
    cliTitle: "Run your Looms from the terminal.",
    cliIntro:
      "Install Intloom, connect your preferred AI models, and run Looms interactively or through the command line.",
    cliInstall: "Install the CLI",
    cliInstallNote:
      "Use Node.js 26.4.0 or later on macOS or Linux. Choose your package manager.",
    cliManager: "Package manager",
    cliModes: {
      interactive:
        "Type intloom to open the workspace. Press n to choose a Loom or Space to find model settings.",
      command:
        "Start a Loom with intloom run. Use intloom result with the Run ID to see what it delivered.",
    },
    cliRunGuide: "Read CLI Documentation",
    cliPreview: {
      label: "CLI demo",
      interactive: "Interactive",
      command: "Command-line",
      pause: "Pause demo",
      play: "Resume demo",
      replay: "Replay demo",
      explore: "Looms",
      select: "Select",
      start: "Start",
      detail: "Run Detail",
      tasks: [
        "Read transcript",
        "Analyze meeting",
        "Draft minutes",
        "Review against source",
        "Save minutes",
      ],
      running: "Running",
      completed: "Completed",
      accepted: "Run accepted",
      highlights: [
        "Start with a 10% rollout.",
        "Maya will check the results on Friday.",
      ],
      output: "2026-12-18-Rollout review.md",
      created: "Created",
      workspaceHint:
        "Follow progress, answer questions when prompted, and open delivered files.",
      shellHint:
        "Use --file to pass the meeting transcript. Keep the Run ID to check the result later.",
      shellNote:
        "Set the default and reasoning models before running Meeting Notes.",
      note: "This demo skips some steps and shortens file paths.",
    },
    studio: {
      label: "Desktop app",
      status: "IN DEVELOPMENT",
      lead: "Run Looms without the terminal.",
      intro:
        "Discover Looms, manage runs, and access your results — all in one desktop workspace.",
    },
    develop: {
      label: "Develop a Loom",
      title: ["", "Build a Loom", " with your coding agent."],
      intro:
        "Install the Skill, then start your prompt with “Use loom-develop” and describe what you need.",
      guide: "Coding agent guide",
      chat: "New chat",
      hint: "Tell your agent how your Loom should work.",
      prompt: ["Use", "loom-develop", "to build a Loom: …"],
      promptLabel: "Prompt for your coding agent",
      editable: "Editable",
      copy: "Copy prompt",
      pause: "Pause tool logos",
      play: "Resume tool logos",
    },
    faqLabel: "Common questions",
    faqHeading: ["About", "Intloom"],
    faqIntro:
      "Learn when to use a Loom, how to check its results, and how to share your own methods.",
    faqGuide: "Write your first Loom",
    faq: [
      {
        id: "faq-output",
        question: "What can Intloom do for me?",
        answer: [
          "With Intloom, you can use methods built by experts without having to master AI technology, write complex prompts or design workflows.",
          "Choose the right Loom and provide the information it needs. Intloom follows the expert’s method to produce the promised result, whether that’s a report, a document, code or another deliverable you can use.",
        ],
      },
      {
        id: "faq-assistant",
        question: "Why use a Loom instead of asking an AI assistant directly?",
        answer: [
          "AI assistants are good at understanding what you want, reasoning through unfamiliar situations and solving problems. A Loom brings an expert’s knowledge, methods, tools and delivery standards together in a reusable package.",
          "You don’t have to explain the task, guide each step or define what counts as a good result every time. A Loom combines AI reasoning with expert practice so you can reuse and manage the same approach across tasks.",
        ],
      },
      {
        id: "faq-reliability",
        question: "How does Intloom make results more reliable?",
        answer: [
          "Intloom combines AI reasoning with code that executes predefined rules. This lets experts specify which decisions to leave to AI and which rules to enforce every time.",
          "A Loom can define the expected result, require specific steps and ask for human confirmation. Intloom records progress so you can trace what happened and resume eligible workflow steps after an interruption.",
          "Automated checks can verify explicit delivery criteria. Conclusions that rely on professional judgment still need evidence, testing or independent review.",
        ],
      },
      {
        id: "faq-skill",
        question: "How is a Loom different from a Skill?",
        answer: [
          "A Skill gives an agent specialized knowledge, methods and instructions. A Loom is a standalone package you can run and share to carry out a task from start to finish.",
          "A Loom can bring together multiple agents, Skills, tools, code and an optional workflow. It defines the inputs, interactions, outputs and acceptance criteria.",
          "You can use both together. A Skill can be part of a Loom, giving its agents the expertise they need to complete the task.",
        ],
      },
      {
        id: "faq-when",
        question: "Which tasks are a good fit for a Loom?",
        answer: [
          "Consider creating a Loom for any task with a clear goal, expertise worth capturing or a method you can use again.",
          "Looms can handle everyday tasks like preparing meeting minutes and converting documents, as well as more complex work like market research, software development and business analysis. Each Loom preserves the method so you and others can use that expertise again.",
          "A Loom doesn’t require a complex workflow or multiple agents.",
        ],
      },
      {
        id: "faq-author",
        question: "How can I reuse and distribute a Loom?",
        answer: [
          "A Loom packages expertise as standalone software. You can version, maintain, publish and share it like any other software package.",
          "Developers and domain experts can keep improving a Loom. Anyone with a compatible Intloom environment can install and run it without rebuilding its agents, Skills, tools or execution logic.",
          "The Loom format is independent of any particular model provider, IDE or AI assistant. You can preserve and share your expertise across AI applications.",
        ],
      },
    ],
  },
  zh: {
    availability: "可通过 npm 安装 Intloom CLI。",
    headline: "一个 AI 原生框架，让你可以",
    signature: ["让专家经验可复用、可分享，", "让专业级 AI 能力触手可及。"],
    ticker: [
      "经验封装",
      "Agent 自主判断",
      "确定性执行",
      "模型可选",
      "运行可追溯",
      "中断可恢复",
      "成果可验证",
      "复用与分发",
    ],
    subtitle: {
      verbs: ["封装", "运行", "分享"],
      firstLineRest: " AI 驱动的",
      secondLine: "专业能力。",
    },
    heroHint: "运行你的第一个 Loom，无需配置 AI 模型。",
    docs: "阅读文档",
    looms: "浏览 Loom 目录",
    principleLabel: "什么是 Intloom？",
    principleMeta: "核心价值",
    principleHeading: ["专业级 AI 能力。", "无需复杂操作。"],
    principleNote:
      "Intloom 是一个运行 Loom 的通用执行框架。它将专家经验、AI 推理与程序执行相结合，让你只需提供必要的信息，就能按照专业方法完成任务，获得明确的成果。",
    principles: [
      {
        id: "feature-simplicity",
        label: "简单使用",
        body: "无需掌握复杂的 AI 技术，只需提供必要的输入。",
      },
      {
        id: "feature-models",
        label: "模型独立",
        body: "不绑定特定模型厂商或 AI 应用，可按需选择兼容的模型。",
      },
      {
        id: "feature-history",
        label: "可控执行",
        body: "按规则执行并记录进度，支持人工确认和符合条件的任务续跑。",
      },
      {
        id: "feature-outcome",
        label: "成果导向",
        body: "围绕明确的交付成果和验收标准组织执行。",
      },
    ],
    featuresLabel: "什么是 Loom？",
    featuresMeta: "主要能力",
    featureHeading: "将专业经验，封装成可运行的能力。",
    featureIntro:
      "Loom 是一个可独立运行、复用和分发的专业能力包。它将完成一项任务所需的专业经验、Agent、Skill、工具、执行逻辑与交付标准组织在一起，让专业能力能够被持续使用和改进。",
    features: [
      {
        id: "feature-expertise",
        label: "专业方法",
        title: ["将专业经验转化为", "可执行的方法。"],
        body: "Loom 将专家在实践中积累的知识、工作方法、判断依据和注意事项封装在一起，让 AI 能够遵循专业方法完成任务。",
        benefit: "让专业经验得以传承，降低使用专业能力的门槛。",
      },
      {
        id: "feature-composition",
        label: "灵活组织",
        title: ["根据任务需要，", "自由组合能力。"],
        body: "Loom 支持将 Agent、Skill、工具、代码和工作流灵活组合。既可以独立完成简单任务，也可以组织多个 Agent 分工协作。",
        benefit: "让复杂任务更容易拆分、维护和持续改进。",
      },
      {
        id: "feature-input",
        label: "清晰交互",
        title: ["在需要你决定时提问。"],
        body: "Loom 可以定义任务开始前需要哪些输入、执行过程中何时需要确认，以及你的每一次选择将如何影响后续工作。",
        benefit: "减少不必要的沟通，让关键决定始终掌握在你手中。",
      },
      {
        id: "feature-rules",
        label: "执行规则",
        title: ["让 AI 判断与", "确定性执行协同工作。"],
        body: "Loom 可以明确哪些环节由 Agent 自主判断，哪些步骤必须按照预设规则执行，并定义执行顺序、分支条件和处理方式。",
        benefit: "减少 AI 自主决策带来的不确定性，让执行过程更加可控。",
      },
      {
        id: "feature-review",
        label: "交付标准",
        title: ["明确交付什么，", "怎样才算完成。"],
        body: "Loom 可以预先定义交付成果的内容、格式和验收条件，让任务围绕明确的目标执行，并对最终结果进行检查和验证。",
        benefit: "让成果质量有据可查，减少理解偏差和重复返工。",
      },
      {
        id: "feature-reuse",
        label: "复用与分发",
        title: ["一次封装，", "持续使用与分享。"],
        body: "Loom 将完成任务所需的专业方法、执行能力和交付标准封装为独立的能力包，可以被安装、反复运行、分享和持续更新。",
        benefit: "让更多人直接使用成熟的专业能力，无需从头构建。",
      },
    ],
    relationship: [
      "Loom 封装专业能力，Intloom 负责运行。",
      "Agent 也可以通过 CLI 调用 Loom。",
    ],
    cliLabel: "Intloom CLI",
    cliTitle: "从终端开始，运行你的 Loom。",
    cliIntro:
      "安装 Intloom，连接你选择的 AI 模型，通过交互式界面或命令行运行 Loom。",
    cliInstall: "安装 CLI",
    cliInstallNote:
      "在 macOS 或 Linux 上使用 Node.js 26.4.0 或更高版本。选择你熟悉的包管理器。",
    cliManager: "选择包管理器",
    cliModes: {
      interactive:
        "输入 intloom 打开工作台，按 n 选择 Loom。需要连接模型时，按空格键找到「设置」。",
      command:
        "用 intloom run 启动 Loom，再用 intloom result 加上运行 ID 查看成果。",
    },
    cliRunGuide: "阅读 CLI 文档",
    cliPreview: {
      label: "CLI 演示",
      interactive: "交互式",
      command: "命令式",
      pause: "暂停演示",
      play: "继续演示",
      replay: "重播演示",
      explore: "浏览 Loom",
      select: "选择",
      start: "启动",
      detail: "运行详情",
      tasks: [
        "读取会议记录",
        "分析会议内容",
        "起草会议纪要",
        "对照原文复核",
        "保存会议纪要",
      ],
      running: "执行中",
      completed: "已完成",
      accepted: "已受理",
      highlights: ["先向 10% 的用户开放。", "Maya 周五复查结果。"],
      output: "2026-12-18-上线评审.md",
      created: "新建",
      workspaceHint:
        "在工作台查看进度、按需回答问题，完成后可直接打开交付文件。",
      shellHint: "用 --file 传入会议记录文件。记下运行 ID，稍后就能查看结果。",
      shellNote:
        "运行 Meeting Notes 前，请先为 default 和 reasoning 配置模型。",
      note: "演示省略了部分操作，文件路径已简写。",
    },
    studio: {
      label: "桌面应用",
      status: "开发中",
      lead: "无需打开终端，也能运行 Loom。",
      intro:
        "在图形化工作台中浏览 Loom、管理任务、查看执行进度并获取交付成果。",
    },
    develop: {
      label: "开发 Loom",
      title: ["和编程 Agent 一起", "开发 Loom", "。"],
      intro: "安装 Skill 后，在对话中调用 loom-develop，说明你的需求。",
      guide: "Agent 开发指南",
      chat: "新对话",
      hint: "让 Agent 按你的要求开发一个 Loom。",
      prompt: ["使用", "loom-develop", "开发一个 Loom：……"],
      promptLabel: "发给编程 Agent 的提示词",
      editable: "可编辑",
      copy: "复制提示词",
      pause: "暂停切换工具图标",
      play: "继续切换工具图标",
    },
    faqLabel: "常见问题",
    faqHeading: ["关于", "Intloom"],
    faqIntro:
      "了解哪些任务适合用 Loom，如何验证成果，以及怎样把自己的工作方法分享给他人。",
    faqGuide: "编写你的第一个 Loom",
    faq: [
      {
        id: "faq-output",
        question: "Intloom 能为我做什么？",
        answer: [
          "Intloom 让你无需掌握复杂的 AI 技术、提示词或工作流设计，就能使用由专家构建的专业能力。",
          "只需选择合适的 Loom，提供必要的输入，Intloom 就会按照其中定义的专业方法执行任务，并交付明确的成果，例如报告、文档、代码或其他可用的产物。",
        ],
      },
      {
        id: "faq-assistant",
        question: "为什么使用 Loom，而不是直接使用 AI 助手？",
        answer: [
          "AI 助手擅长理解意图、灵活推理和解决问题，而 Loom 将专业经验、执行方法、工具和交付标准封装为可重复使用的能力。",
          "你无需每次重新描述任务、指导执行过程或制定交付标准。Loom 让 AI 的智能与专家的经验相结合，将一次性的任务执行转化为可复用、可管理的专业能力。",
        ],
      },
      {
        id: "faq-reliability",
        question: "Intloom 如何提高结果的可靠性？",
        answer: [
          "Intloom 将 AI 推理与程序执行相结合。专家可以指定哪些环节交给 AI 判断，哪些规则每次都必须遵守。",
          "Loom 可以定义交付目标、必经步骤和需要人工确认的环节。Intloom 记录执行进度，方便你追溯过程。任务中断后，你可以从符合条件的工作流步骤续跑。",
          "自动校验可以检查明确的交付条件。涉及专业判断的结论，仍需要结合证据、测试或独立评审进行确认。",
        ],
      },
      {
        id: "faq-skill",
        question: "Loom 与 Skill 有什么区别？",
        answer: [
          "Skill 为 Agent 提供特定的知识、方法和操作指导，而 Loom 是一个面向完整任务交付的、可独立运行和分发的能力包。",
          "一个 Loom 可以组织多个 Agent、Skill、工具、代码以及可选的 Workflow，并定义输入、交互、输出和验收标准。",
          "Loom 与 Skill 并不互斥。Skill 可以成为 Loom 的组成部分，共同构建更完整的专业能力。",
        ],
      },
      {
        id: "faq-when",
        question: "哪些任务适合做成 Loom？",
        answer: [
          "任何拥有明确目标、可沉淀的专业经验或可复用执行方法的任务，都适合考虑封装为 Loom。",
          "无论是简单的会议纪要整理、文档转换，还是复杂的市场研究、软件开发和业务分析，Loom 的价值都在于将解决问题的方法沉淀下来，让专业能力能够被持续复用。",
          "任务不一定需要复杂的 Workflow，也不一定需要多个 Agent。",
        ],
      },
      {
        id: "faq-author",
        question: "如何复用和分发 Loom？",
        answer: [
          "Loom 以独立的软件包形式组织专业能力，可以像软件包一样进行版本管理、维护、发布和共享。",
          "开发者和领域专家可以持续完善自己的 Loom，而使用者可以在兼容的 Intloom 环境中安装并运行它，无需重新构建其中的 Agent、Skill、工具或执行逻辑。",
          "Loom 的设计不绑定特定的模型厂商、IDE 或 AI 助手，让专业能力能够独立于具体的 AI 应用进行沉淀和分发。",
        ],
      },
    ],
  },
} as const;

export type HomeCopy = (typeof homeCopy)[keyof typeof homeCopy];

export function featureCaption({ id, label }: HomeCopy["features"][number]) {
  const term = homeCopy.en.features.find((feature) => feature.id === id)?.label;
  return term && term !== label ? `${label} · ${term}` : label;
}

export function subtitleText(lang: keyof typeof homeCopy) {
  const { verbs, firstLineRest, secondLine } = homeCopy[lang].subtitle;
  return new Intl.ListFormat(lang).format(verbs) + firstLineRest + secondLine;
}
