import { type Drawing, icon, path, point, rect, text } from "./drawing.ts";

export function review({ compact, t, svg }: Drawing) {
  const title = t("Reviewing meeting minutes", "会议纪要的复核流程");
  const description = t(
    "Code reads the meeting text. Agents analyze, draft and review it. Code saves the minutes if either review passes. If the draft still fails after one revision, the Workflow returns feedback without saving a file.",
    "Code 读取会议原文，Agent 分析、起草和复核。初次复核通过就由 Code 保存纪要，否则修订一次再复核。再次复核通过则保存，仍未通过则只返回复核意见。",
  );
  const steps = [
    [t("Read notes", "读取原文"), "Code"],
    [t("Analyze", "分析"), "Agent"],
    [t("Draft", "起草"), "Agent"],
    [t("Review", "初次复核"), "Agent"],
  ] as const;
  const pass = t("Pass", "通过");
  const revise = t("Revise once", "修订一次");
  const recheck = t("Recheck", "再次复核");
  const save = t(compact ? "Save file" : "Save minutes", "保存纪要");
  const feedback = t("Return feedback", "返回复核意见");
  const failed = t("Still fails", "仍未通过");

  if (compact) {
    return svg(
      492,
      title,
      description,
      ...steps.map(([name, role], i) => {
        const y = 34 + 49 * i;
        return [
          point(34, y, i === 3 ? "decision" : "step"),
          text(62, y + 6, name, "label"),
          text(302, y + 5, role, "mono", "end"),
          i < 3 ? path(`M34 ${y + 7}V${y + (i === 2 ? 34 : 39)}`) : "",
        ].join("\n");
      }),
      path("M46 181V196Q46 212 62 212H265Q297 212 297 244V394", "pass"),
      text(208, 202, pass, "key", "middle"),
      path("M34 193V254"),
      text(54, 239, t("Issues found", "需修订"), "sub"),
      point(34, 264),
      text(62, 270, revise, "label"),
      text(275, 269, "Agent", "mono", "end"),
      path("M34 271V311"),
      point(34, 326, "decision"),
      text(62, 316, recheck, "label"),
      text(275, 316, "Agent", "mono", "end"),
      path("M46 326H295", "pass"),
      text(208, 351, pass, "key", "middle"),
      path("M34 338V394"),
      text(51, 371, failed, "sub"),
      rect(14, 397, 156, 78),
      icon("report", 36, 419),
      text(57, 425, t("No file", "无文件"), "sub"),
      text(26, 457, feedback, "body"),
      rect(182, 397, 140, 78, true),
      icon("check", 204, 419, true),
      text(223, 425, "Code", "mono"),
      text(194, 457, save, "focus"),
    );
  }
  return svg(
    318,
    title,
    description,
    ...steps.map(([name, role], i) => {
      const x = 76 + 124 * i;
      return [
        text(x, 38, name, "label", "middle"),
        text(x, 62, role, "mono", "middle"),
        point(x, 84, i === 3 ? "decision" : "step"),
        i < 3 ? path(`M${x + 7} 84H${x + (i === 2 ? 109 : 114)}`) : "",
      ].join("\n");
    }),
    path("M460 84H592", "pass"),
    text(526, 71, pass, "key", "middle"),
    point(608, 84, "end"),
    text(608, 38, save, "focus", "middle"),
    text(608, 62, "Code", "mono", "middle"),
    path("M448 96V114Q448 134 428 134H96Q76 134 76 154V217"),
    text(247, 121, t("Issues found", "需修订"), "sub", "middle"),
    point(76, 227),
    text(76, 263, revise, "label", "middle"),
    text(76, 287, "Agent", "mono", "middle"),
    path("M83 227H309"),
    point(324, 227, "decision"),
    text(324, 263, recheck, "label", "middle"),
    text(324, 287, "Agent", "mono", "middle"),
    path("M324 215V196Q324 174 346 174H586Q608 174 608 152V100", "pass"),
    text(490, 161, pass, "key", "middle"),
    path("M336 227H589"),
    text(465, 214, failed, "sub", "middle"),
    icon("report", 608, 227),
    text(608, 263, feedback, "label", "middle"),
    text(608, 287, t("No file saved", "不生成文件"), "sub", "middle"),
  );
}

export function survey({ compact, t, svg }: Drawing) {
  const title = t("Checking a survey claim", "核对文章中的调查结论");
  const description = t(
    "A tool confirms that 8 out of 10 is 80%. AI checks who the article calls “users”. The report recommends specifying that 8 of the 10 trial participants would keep using the product.",
    "工具确认 8 除以 10 等于 80%，AI 核对「用户」指的是谁。审阅报告建议写明：10 位试用者中，有 8 位愿意继续使用这款产品。",
  );
  const input = t("Article and survey", "文章与原始调查");
  const calculation = t("Calculation tool", "工具核对数据");
  const wording = t("AI checks the wording", "AI 分析措辞");
  const question = t("Who are the “users”?", "「用户」指的是谁？");
  const sample = t("10 trial participants", "参与调查的 10 位试用者");
  const report = t("Review report", "审阅报告");
  const bars = (x: number, y: number) =>
    Array.from(
      { length: 10 },
      (_, i) =>
        `<rect x="${x + 20 * i}" y="${y}" width="13" height="21" fill="${i < 8 ? "#1ed63b" : "#1a1e1b"}" stroke="${i < 8 ? "#1ed63b" : "#9ca79f"}"/>`,
    ).join("\n");
  if (compact) {
    return svg(
      418,
      title,
      description,
      icon("file", 21, 31),
      text(45, 37, input, "label"),
      path("M21 50V244", "wire"),
      path("M21 121H41"),
      rect(44, 65, 248, 112),
      text(62, 92, calculation, "label"),
      bars(62, 106),
      text(62, 156, "8 ÷ 10 = 80%", "key"),
      path("M21 244H41"),
      rect(44, 192, 248, 104),
      text(62, 221, wording, "label"),
      text(62, 250, question),
      text(62, 276, sample, "sub"),
      path("M292 121H315V244H292", "wire"),
      path("M315 244V356H295", "pass"),
      rect(44, 311, 248, 91, true),
      text(62, 338, report, "focus"),
      text(62, 364, t("8 of 10 trial users would", "10 位试用者中，有 8 位")),
      text(62, 386, t("keep using the product.", "愿意继续使用这款产品。")),
    );
  }
  return svg(
    324,
    title,
    description,
    icon("file", 272, 32),
    text(296, 38, input, "label"),
    path("M360 53V68M180 68H540", "wire"),
    path("M180 68V88"),
    path("M540 68V88"),
    rect(24, 91, 312, 116),
    rect(384, 91, 312, 116),
    text(46, 121, calculation, "label"),
    bars(46, 135),
    text(46, 186, "8 ÷ 10 = 80%", "key"),
    text(406, 121, wording, "label"),
    text(406, 154, question),
    text(406, 185, sample, "sub"),
    path("M180 207V226H540V207", "wire"),
    path("M360 226V246", "pass"),
    rect(24, 249, 672, 55, true),
    icon("report", 50, 276, true),
    text(74, 283, report, "focus"),
    text(
      230,
      283,
      t(
        "8 of 10 trial users would keep using the product.",
        "10 位试用者中，有 8 位愿意继续使用这款产品。",
      ),
    ),
  );
}
