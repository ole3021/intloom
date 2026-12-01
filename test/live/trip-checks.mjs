export function tripChecks(name, data) {
  if (name === "missing") {
    const question = data?.question ?? "";
    return {
      branch: data?.status === "needs_info",
      asksDestination: /目的地|哪[个座里儿]|什么城市/.test(question),
      singleQuestion:
        (question.match(/[？?]/g)?.length ?? 0) <= 1 &&
        !/预算|几天|日期|出发地|住宿|偏好|人数/.test(question),
    };
  }
  const days = data?.plan?.days ?? [];
  const activities = (days[0]?.activities ?? []).map(
    (a) => `${a.title} ${a.description} ${a.location?.name ?? ""}`,
  );
  const pace = name === "pace";
  const museum = pace ? /苏州博物馆|苏博/ : /南京博物院|南博/;
  const morning = /早上|早晨|上午|早间/;
  const morningTitle = days[0]?.title.split(/下午|午后/)[0] ?? "";
  return {
    branch: data?.status === "planned",
    destination:
      data?.plan?.destination?.includes(pace ? "苏州" : "南京") === true,
    dayCount: days.length === (pace ? 2 : 1),
    date: pace
      ? days.length > 0 && days.every((d) => d.date === undefined)
      : days[0]?.date === "2027-03-14",
    booking: activities.some(
      (a) =>
        museum.test(a) &&
        (morning.test(a) ||
          (morning.test(morningTitle) && museum.test(morningTitle))),
    ),
    nextActivity: pace
      ? /园林|拙政园|留园|狮子林|网师园|沧浪亭|艺圃|耦园/.test(
          JSON.stringify(days[1]?.activities ?? []),
        )
      : activities.some((a) => /下午|午后/.test(a) && !museum.test(a)),
  };
}
