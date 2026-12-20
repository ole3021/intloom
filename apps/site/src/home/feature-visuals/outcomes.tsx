import { Glyph } from "./glyph.tsx";
import s from "./outcomes.module.css";

const criteria = [
  [s.rectangle, "M-21-8H21V8H-21Z"],
  [s.circle, "M-12 0a12 12 0 1 1 24 0a12 12 0 1 1 -24 0Z"],
  [s.triangle, "M0-14L16 11H-16Z"],
] as const;

export function OutcomeVisual({ zh }: { zh: boolean }) {
  return (
    <>
      <text x="19" y="27" textAnchor="start">
        {zh ? "交付条件" : "Delivery criteria"}
      </text>
      <svg
        aria-hidden="true"
        x="158"
        y="17"
        width="64"
        height="20"
        overflow="hidden"
      >
        <g
          className={s.count}
          textAnchor="end"
          fontSize="11.5"
          fill="var(--sub)"
        >
          {[0, 1, 2, 3].map((n) => (
            <text
              key={n}
              x="63"
              y={10 + 20 * n}
              fill={n === 3 ? "var(--signal)" : undefined}
            >
              0{n} / 03
            </text>
          ))}
        </g>
      </svg>
      <path
        d="M50 99v28h140V99M120 99v86"
        stroke="var(--wire)"
        strokeDasharray="3 3"
        fill="none"
      />
      {criteria.map(([style, shape], i) => {
        const x = 50 + 70 * i;
        return (
          <g key={shape} className={style}>
            <path className={s.trace} d={`M${x} 99v28H120`} pathLength="1" />
            <g transform={`translate(${x} 73)`}>
              <rect className={s.tile} x="-30" y="-26" width="60" height="52" />
              <path
                d={shape}
                fill="none"
                stroke="var(--wire)"
                strokeDasharray="3 3"
              />
              {i === 2 && (
                <text className={s.missing} y="2">
                  ?
                </text>
              )}
              <path
                d={shape}
                className={s.form}
                stroke="var(--signal)"
                fill="#1d4526"
                strokeWidth="1.35"
              />
            </g>
          </g>
        );
      })}
      <path className={s.release} d="M120 127v58" pathLength="1" />
      <circle cx="120" cy="127" r="4" className={s.junction} />
      {[-1, 1].map((sign) => (
        <g key={sign} transform={`translate(120 148) scale(${sign} 1)`}>
          <g className={s.gate}>
            <rect width="34" height="9" />
            <path d="M5 7l3-5M12 7l3-5M19 7l3-5M26 7l3-5" />
          </g>
        </g>
      ))}
      <text
        x="184"
        y="153"
        fontSize="11"
        fill="var(--sub)"
        className={s.blocked}
      >
        {zh ? "待补齐" : "Missing"}
      </text>
      <g className={s.output}>
        <rect x="65" y="185" width="110" height="34" stroke="currentColor" />
        <Glyph name="file" x={87} y={202} size={18} />
        <text className={s.pending} x="122" y="202" fill="var(--sub)">
          {zh ? "待交付" : "Pending"}
        </text>
        <g className={s.ready}>
          <text x="122" y="202" fill="var(--signal)">
            {zh ? "可交付" : "Ready"}
          </text>
          <path
            d="M152 202l4 4 8-9"
            stroke="var(--signal)"
            strokeWidth="2"
            fill="none"
          />
        </g>
      </g>
    </>
  );
}
