export const helloCommand = "npx intloom run @intloom/hello-loom";
export const cliRelease = "0.4.0";
export const installTools = [
  { name: "npm", install: "npm install -g" },
  { name: "Bun", install: "bun add -g" },
  { name: "pnpm", install: "pnpm add -g" },
  { name: "Yarn Classic", install: "yarn global add" },
] as const;

export const homeCopy = {
  en: {
    headline: "An AI-native framework for",
    signature: ["Expert-level AI capabilities.", "Without the complexity."],
    ticker: [
      "Rules in code",
      "Agent judgment",
      "Workflow checkpoints",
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
    cliLink: "Set up the CLI",
    docs: "Read the docs",
    looms: "Explore Looms",
    principleLabel: "What is Intloom?",
    principles: [
      "Outcome-driven.",
      "Reliable by design.",
      "Observable by default.",
      "Simple to develop.",
    ],
    principleNote:
      "Intloom runs Loom packages that give agents expert methods and tools to turn raw input into finished work.",
    featuresLabel: "What is a Loom?",
    featureHeading: "A Loom gives agents expertise and direction.",
    featureIntro:
      "A Loom can put rules in code, set the order of steps in a workflow, and check the result against the task’s criteria.",
    features: [
      {
        label: "Agent",
        short: "Agent",
        title: "Give the agent skills and tools.",
        body: "Trip Planner’s skill guides its planning decisions. When a traveler asks for less walking, the agent can call a tool to read advice for a gentler pace.",
        flow: "Less walking → look up pace guidance → adapt the itinerary",
      },
      {
        label: "Code",
        short: "Code",
        title: "Write the rule once.",
        body: "Hello Loom uses a function to choose a greeting from the nickname, language, and local time. A Code entry can do this without a model.",
        flow: "Nickname + local time → personal greeting",
      },
      {
        label: "Workflow",
        short: "Workflow",
        title: "Put review before delivery.",
        body: "Meeting Notes drafts the minutes, reviews them, and can revise once. The workflow only sends an approved draft to the file-writing step.",
        flow: "Draft → review → deliver, or revise once",
      },
      {
        label: "Validation",
        short: "Validation",
        title: "Check the minutes against the source.",
        body: "Meeting Notes compares the draft and its highlights with the original transcript. The reviewer checks for accuracy and omissions, then approves the draft or identifies what needs to change.",
        flow: "Transcript + draft → review → approval or issues",
      },
      {
        label: "Build",
        short: "Build",
        title: "Build a package for one task.",
        body: "Declare the entry in loom.yaml, check the project, then build it. The dist/ directory holds the package that Intloom can load.",
        flow: "Author project → check → build → dist/",
      },
      {
        label: "Share",
        short: "Share",
        title: "Pass on a working package.",
        body: "Share the built Loom so someone else can load it in a compatible Intloom host. The same Hello Loom greets each person by their own nickname.",
        flow: "One package → independent runs → personal greetings",
      },
    ],
    example: {
      title: "What a Loom delivers",
      intro:
        "Intloom ran Meeting Notes on two synthetic inputs. This Loom checks that the source is a meeting before drafting, then reviews the minutes against the source before saving.",
      runs: [
        {
          input: "Release meeting transcript",
          finding:
            "The minutes kept the November 30 date for the 10% rollout. They also made clear that nobody had set a date for the full rollout.",
          result: "1 Markdown file + highlights",
        },
        {
          input: "Plant care instructions",
          finding:
            "Meeting Notes identified the text as unrelated to a meeting and returned that reason. The run stopped before drafting.",
          result: "No file created",
        },
      ],
      guide: "Read the Meeting Notes guide",
    },
    cliLabel: "Intloom CLI",
    cliTitle: "Run a Loom from the terminal.",
    cliInstall: "Install the CLI",
    cliInstallNote:
      "On macOS or Linux, use Node 22 (22.22 or later), 24 or 26. Choose a package manager, install the CLI and check its version.",
    cliManager: "Package manager",
    cliStart: "Start the local service",
    cliStartNote:
      "Run this from any directory. Once the service is ready, press Ctrl+C to leave the status view. The service stays running.",
    cliRun: "Install and run a Loom",
    cliRunNote:
      "Install a Loom built for CLI 0.4 by package name or archive path. Use its name to list its commands, then run one with a JSON input file. Follow the result using the returned run ID.",
    cliTemplates: "Replace uppercase names with the values for your Loom.",
    cliDevNote:
      "Working from the 0.6.0 checkout? Its CLI checks, builds and runs Looms through Compiler and Kernel.",
    cliSetupGuide: "Set up the development CLI",
    cliRunGuide: "Run with the development CLI",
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
    faqTitle: "Frequently asked questions",
    faq: [
      {
        question: "When does a task need a Loom?",
        answer:
          "A Loom is useful when the input changes but the method or quality standard should stay the same. Meeting minutes, for instance, need to reflect each new discussion while keeping decisions separate from open questions.",
      },
      {
        question: "What stays in human hands?",
        answer:
          "The author sets the rules for the task. The person running it chooses the input and can answer questions or decline permission requests through the host. Afterward, they can inspect the result and decide whether to use it.",
      },
      {
        question: "Does every Loom need an AI model?",
        answer:
          "No. A Loom can be a single function that applies a known rule without calling a model. Use an agent when the work calls for interpretation or judgment.",
      },
      {
        question: "What happens if a result fails review?",
        answer:
          "The Loom’s author defines what happens next. Meeting Notes revises a rejected draft once and checks it again. If it still fails, it returns an explanation and saves no minutes.",
      },
    ],
    principleHeading: [
      "Agents provide",
      "intelligence.",
      "IntLoom deliver",
      "reliable results.",
    ],
  },
  zh: {
    headline: "一个 AI 原生框架，让你可以",
    signature: ["轻松使用专业级 AI 能力，", "无需复杂操作。"],
    ticker: ["代码表达规则", "Agent 自主判断", "工作流检查点", "运行可追溯"],
    subtitle: {
      phrases: [
        ["封装", "可复用的", " Agent 能力"],
        ["运行", "已封装的", "专家级 Agent"],
        ["观察", "并掌控", " Agent 的执行过程"],
      ],
      punctuation: "。",
    },
    proposed: "规划中的 CLI 命令 · 尚未开放",
    cliLink: "安装 CLI",
    docs: "阅读文档（英文）",
    looms: "浏览 Loom 目录",
    principleLabel: "什么是 Intloom？",
    principles: ["结果驱动、", "原生可靠、", "默认透明、", "开发简洁。"],
    principleNote:
      "Intloom 运行 Loom 包，让 Agent 借助专业方法和工具，把原始输入变成可用的成果。",
    featuresLabel: "什么是 Loom？",
    featureHeading: "Loom 让 Agent 有专长，做事有章法。",
    featureIntro:
      "Loom 可以用代码落实规则，用工作流规定哪些步骤必须先做，再按任务标准验证结果。",
    features: [
      {
        label: "Agent",
        short: "Agent",
        title: "给 Agent 配上技能和工具。",
        body: "Trip Planner 的 Skill 指导 Agent 安排行程。旅客想少走路时，Agent 可以调用工具，查阅慢节奏出行的建议，再据此调整行程。",
        flow: "少走路的偏好 → 查阅建议 → 调整行程",
      },
      {
        label: "Code",
        short: "Code",
        title: "把明确的规则写成函数。",
        body: "Hello Loom 根据昵称、语言和当地时间选择问候语。用 Code 作为入口就能完成，不需要调用模型。",
        flow: "昵称 + 当地时间 → 个性化问候",
      },
      {
        label: "Workflow",
        short: "流程",
        title: "把复核放在交付之前。",
        body: "Meeting Notes 先拟稿，再复核，必要时修订一次。只有通过复核的草稿才进入文件写入步骤。",
        flow: "起草 → 复核 → 交付，或修订一次",
      },
      {
        label: "验证",
        short: "验证",
        title: "对照原文，核实纪要。",
        body: "Meeting Notes 将纪要草稿和要点逐一与会议原文比对，检查有无失实或遗漏。复核通过就交付，有问题就指出需要修改的地方。",
        flow: "原文 + 草稿 → 复核 → 通过或列出问题",
      },
      {
        label: "构建",
        short: "构建",
        title: "把一项任务做成包。",
        body: "在 loom.yaml 中声明入口，检查项目后再构建。dist/ 目录里就是 Intloom 可以加载的包。",
        flow: "作者项目 → 检查 → 构建 → dist/",
      },
      {
        label: "分享",
        short: "分享",
        title: "把可运行的包交给别人。",
        body: "别人可以在兼容的 Intloom 宿主中加载构建好的 Loom 包。同一个 Hello Loom 接收不同昵称，就能分别给出问候。",
        flow: "同一个包 → 独立运行 → 个性化问候",
      },
    ],
    example: {
      title: "一次 Loom 运行能交付什么？",
      intro:
        "Intloom 用两份合成材料分别运行了 Meeting Notes。这个 Loom 先判断输入是不是会议记录，再起草纪要；只有与原文核对通过，才会保存文件。",
      runs: [
        {
          input: "发布协调会记录",
          finding:
            "纪要保留了已定事项：11 月 30 日开始 10% 灰度发布。同时明确写出，全量发布日期尚未确定。",
          result: "1 份 Markdown 纪要及会议要点",
        },
        {
          input: "盆栽养护说明",
          finding:
            "Meeting Notes 识别出这份材料不是会议记录，说明原因后结束运行，没有进入起草环节。",
          result: "未生成文件",
        },
      ],
      guide: "查看 Meeting Notes 指南（英文）",
    },
    cliLabel: "Intloom CLI",
    cliTitle: "在终端运行 Loom。",
    cliInstall: "安装 CLI",
    cliInstallNote:
      "在 macOS 或 Linux 上，使用 Node 22（至少 22.22）、24 或 26。选择包管理器，安装 CLI 并确认版本。",
    cliManager: "选择包管理器",
    cliStart: "启动本地服务",
    cliStartNote:
      "在任意目录执行。服务就绪后，按 Ctrl+C 退出状态视图即可继续输入命令，服务仍在运行。",
    cliRun: "安装并运行 Loom",
    cliRunNote:
      "用包名或压缩包路径安装适用于 CLI 0.4 的 Loom。按名称查看它支持的命令，选择命令并传入 JSON 输入文件，再用返回的运行 ID 查看结果。",
    cliTemplates: "将大写占位符替换为实际的包名、命令和运行 ID。",
    cliDevNote:
      "使用 0.6.0 源码开发？该版本的 CLI 通过 Compiler 与 Kernel 检查、构建和运行 Loom。",
    cliSetupGuide: "安装开发版 CLI",
    cliRunGuide: "用开发版 CLI 运行 Loom",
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
    faqTitle: "常见问题",
    faq: [
      {
        question: "什么任务适合用 Loom？",
        answer:
          "每次输入不同，但做事的方法或交付标准需要保持一致时，Loom 就有用。例如，每场会议讨论的内容不同，纪要却都要分清哪些事已经决定、哪些问题还没有结论。",
      },
      {
        question: "哪些决定仍由人来做？",
        answer:
          "作者为任务制定规则，使用者选择输入。运行中遇到提问或授权请求，使用者可以通过宿主回答问题或拒绝授权。运行结束后，是否采用交付结果，仍由使用者决定。",
      },
      {
        question: "每个 Loom 都需要 AI 模型吗？",
        answer:
          "不需要。规则明确时，一个函数就可以完成任务，无需调用模型。需要理解材料或作判断时，再引入 Agent。",
      },
      {
        question: "结果没有通过复核，会怎样？",
        answer:
          "后续步骤由 Loom 作者定义。例如，Meeting Notes 会对未通过的草稿修订一次，再次复核。如果仍未通过，它会说明原因，不保存纪要文件。",
      },
    ],
    principleHeading: [
      "Agent 提供",
      "智能判断。",
      "IntLoom 交付",
      "可靠的结果。",
    ],
  },
} as const;

export type HomeCopy = (typeof homeCopy)[keyof typeof homeCopy];

export function subtitleText(lang: keyof typeof homeCopy) {
  const { phrases, punctuation } = homeCopy[lang].subtitle;
  const endings = phrases.map((phrase) => phrase.join(""));
  return endings.join(lang === "en" ? "; " : "；") + punctuation;
}
