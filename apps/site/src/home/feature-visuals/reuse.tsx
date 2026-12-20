import type { CSSProperties } from "react";
import { Glyph } from "./glyph.tsx";
import motion from "./reuse.module.css";

const inputs = [
  "M-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z",
  "M0 -12L12 0L0 12L-12 0Z",
  "M0 -12L11 9H-11Z",
];
const hexagon = "M0 -20L17.32 -10V10L0 20L-17.32 10V-10Z";
const marks = "M108 -6h7l-5 12h-7ZM119 -6h7l-5 12h-7ZM130 -6h7l-5 12h-7Z";

export function ReuseVisual() {
  return (
    <>
      <rect
        x="81"
        y="18"
        width="78"
        height="204"
        fill="var(--dark)"
        stroke="var(--sub)"
        strokeWidth="1.25"
      />
      <path d="M81 58H159" stroke="var(--wire)" />
      <Glyph name="box" x={101} y={38} size={22} color="var(--signal)" />
      <text x="134" y="39" fontWeight="600">
        LOOM
      </text>
      <path d="M88 70V210M152 70V210" stroke="var(--metal)" strokeWidth="1.5" />
      <g className={motion.press}>
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <rect x="29" y="-9" width="6" height="18" fill="var(--signal)" />
            <path
              className={motion.jaw}
              d="M-17.32 -20L0 -10V10L-17.32 20M0 0H12.68"
              fill="none"
              stroke="var(--signal)"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
      </g>
      {inputs.map((shape, i) => (
        <g
          key={shape}
          transform={`translate(0 ${86 + 54 * i})`}
          style={
            { "--delay": `calc(var(--cycle) * ${i * 0.248})` } as CSSProperties
          }
        >
          <path
            transform="translate(32 0)"
            d={shape}
            className={motion.input}
            fill="var(--metal)"
            stroke="var(--ink)"
            strokeWidth="1.4"
          />
          <g
            fill="none"
            stroke="var(--wire)"
            strokeDasharray="3 3"
            strokeWidth="1.1"
          >
            <path d="M50 0H81M159 0H182" />
            <path d={hexagon} transform="translate(205 0)" />
          </g>
          <path
            d="M76 -5L81 0L76 5M177 -5L182 0L177 5"
            fill="none"
            stroke="var(--sub)"
          />
          <g className={motion.slot}>
            <rect
              x="96"
              y="-13"
              width="48"
              height="26"
              fill="var(--metal)"
              stroke="var(--wire)"
            />
            <path d={marks} fill="var(--wire)" />
          </g>
          <g className={[motion.first, motion.second, motion.third][i]}>
            <g className={motion.printed}>
              <rect
                x="96"
                y="-13"
                width="48"
                height="26"
                fill="var(--tint)"
                stroke="var(--signal)"
              />
              <path d={marks} fill="var(--signal)" />
            </g>
            <g fill="none" stroke="var(--signal)" strokeWidth="1.25">
              <path
                className={motion.inlet}
                pathLength="1"
                d="M50 0H81L76 5M81 0L76 -5"
              />
              <path
                className={motion.outlet}
                pathLength="1"
                d="M159 0H182L177 5M182 0L177 -5"
              />
            </g>
            <g
              className={motion.token}
              stroke="var(--signal)"
              strokeWidth="1.4"
            >
              <path className={motion.imprint} d={hexagon} fill="var(--tint)" />
              <path className={motion.core} d={shape} fill="var(--dark)" />
            </g>
          </g>
        </g>
      ))}
    </>
  );
}
