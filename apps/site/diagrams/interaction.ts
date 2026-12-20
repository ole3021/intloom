import { type Drawing, path, rect, text } from "./drawing.ts";

export function interaction({ compact, t, svg }: Drawing) {
  const code = compact ? 49 : 94;
  const host = compact ? 168 : 360;
  const client = compact ? 287 : 626;
  const actorWidth = compact ? 76 : 144;
  const actors = [
    [code, "Code"],
    [host, "Kernel"],
    [client, t("Client", "客户端")],
  ] as const;

  function message(
    from: number,
    to: number,
    y: number,
    label: string,
    style: "arrow" | "optional" | "pass" = "arrow",
  ) {
    const gap = from < to ? 4 : -4;
    return [
      path(`M${from + gap} ${y}H${to - gap}`, style),
      text((from + to) / 2, y - 9, label, "body", "middle"),
    ].join("\n");
  }

  const other = [
    [t("Invalid answer", "回答无效"), t("Correct it", "更正后重答"), "pending"],
    [
      t("Defer if allowed", "允许暂缓时"),
      t("Return later", "稍后重答"),
      "deferred",
    ],
    [t("Skip if allowed", "允许跳过时"), t("Continue", "继续执行"), "skipped"],
  ] as const;
  return svg(
    compact ? 561 : 512,
    t("A valid answer to user.ask", "一次有效的 user.ask 回答"),
    t(
      "Code waits for the client to answer. The execution process validates the reply. Kernel records a valid answer or permitted skip before Code continues. An invalid answer or deferral leaves the question open.",
      "Code 提问并等待。客户端提交回答后，执行进程负责校验。Kernel 记录有效回答或获准的跳过请求后，Code 继续执行。回答无效或暂缓时，问题仍待处理。",
    ),
    ...actors.map(([x, label]) =>
      [
        rect(x - actorWidth / 2, 17, actorWidth, 40),
        text(x, 43, label, "label", "middle"),
        path(`M${x} 57V417`, "guide"),
      ].join("\n"),
    ),
    message(code, host, 102, "user.ask()"),
    rect(host - 48, 119, 96, 32),
    text(host, 140, "pending", "mono", "middle"),
    message(
      host,
      client,
      192,
      compact ? "questionId" : t("Question + questionId", "问题与 questionId"),
    ),
    message(client, host, 235, t("Answer", "提交回答")),
    message(host, code, 277, t("Validate", "校验回答")),
    message(code, host, 319, t("Valid", "校验通过"), "optional"),
    rect(host - 93, 336, 186, 33, true),
    text(host, 359, t("Record decision", "记录决定"), "focus", "middle"),
    message(host, code, 411, t("Resume", "交还答案"), "pass"),
    message(host, client, 411, "accepted", "optional"),
    ...other.map(([action, effect, state], i) => {
      if (compact) {
        const y = 461 + i * 37;
        return [
          text(14, y, action, "sub"),
          text(144, y, state, "mono"),
          text(322, y, effect, "sub", "end"),
        ].join("\n");
      }
      const x = 22 + i * 233;
      return [
        text(x, 460, action, "label"),
        text(x, 486, `${state} · ${effect}`, "sub"),
      ].join("\n");
    }),
  );
}
