import { Glyph } from "./glyph.tsx";
import s from "./workflow.module.css";

export function WorkflowVisual({ zh }: { zh: boolean }) {
  const stages = zh
    ? ["提交校验", "未通过", "修正中", "重新校验", "校验通过"]
    : ["Checking", "Check failed", "Revising", "Rechecking", "Check passed"];
  const submit = "M164 40.35A91 91 0 0 1 164 199.65";
  const retry = "M76 199.65A91 91 0 0 1 76 40.35";
  return (
    <>
      <g fill="none">
        <path d={submit + retry} stroke="var(--wire)" strokeDasharray="4 3" />
        <path d={submit} pathLength="1" className={s.submit} />
        <path d={retry} pathLength="1" className={s.retry} />
        <path d={submit} pathLength="1" className={s.recheck} />
        <path d="M205 117l6 6 6-6" strokeWidth="1.65" stroke="var(--signal)" />
        <path d="M23 123l6-6 6 6" strokeWidth="1.65" stroke="var(--sub)" />
      </g>
      {(["agent", "code"] as const).map((name, i) => (
        <g key={name} transform={`translate(0 ${i ? 207 : 33})`}>
          <g className={s[name]}>
            <rect x="76" y="-17" width="88" height="34" stroke="currentColor" />
            <Glyph name={name} x={96} y={0} size={19} />
          </g>
          <text x="132" y="0" fontWeight="600">
            {i ? "Code" : "Agent"}
          </text>
        </g>
      ))}
      <path
        d="M88 68H133L152 87V145H88Z"
        className={s.file}
        fill="var(--dark)"
      />
      <path d="M133 68V87H152" stroke="var(--sub)" fill="var(--metal)" />
      <rect x="99" y="83" width="22" height="4" />
      <path d="M99 99h42v3H99zM99 109h33v3H99z" fill="var(--sub)" />
      <rect
        x="99"
        y="122"
        width="42"
        height="10"
        fill="none"
        strokeDasharray="3 2"
        className={s.field}
      />
      <rect
        x="101"
        y="124"
        width="38"
        height="6"
        fill="var(--signal)"
        className={s.revision}
      />
      <g className={s.failure}>
        <circle
          cx="151"
          cy="141"
          r="11"
          fill="var(--metal)"
          stroke="var(--ink)"
        />
        <text x="151" y="141" fontSize="14" fontWeight="600">
          !
        </text>
      </g>
      <g className={s.pass} stroke="var(--signal)">
        <circle cx="151" cy="141" r="11" fill="var(--tint)" />
        <path d="M145 141l4 4 9-9" strokeWidth="2" fill="none" />
      </g>
      <svg
        aria-hidden="true"
        x="40"
        y="155"
        width="160"
        height="22"
        overflow="hidden"
      >
        <g className={s.status}>
          {stages.map((label, i) => (
            <text
              key={label}
              x="80"
              y={11 + 22 * i}
              fill={i === 4 ? "var(--signal)" : undefined}
            >
              {label}
            </text>
          ))}
        </g>
      </svg>
    </>
  );
}
