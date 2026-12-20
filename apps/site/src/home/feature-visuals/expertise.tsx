import type { CSSProperties } from "react";
import { Glyph } from "./glyph.tsx";
import s from "./expertise.module.css";

export function ExpertiseVisual({ zh }: { zh: boolean }) {
  const sources = [
    ["book", zh ? "知识" : "Knowledge", s.knowledge, 109, 39, 28],
    ["workflow", zh ? "方法" : "Methods", s.method, 146, 34, 40],
    ["branch", zh ? "规则" : "Rules", s.rules, 139, 40, 25],
    ["skill", zh ? "验证" : "Checks", s.checks, 176, 31, 38],
  ] as const;
  const start = zh ? 81 : 93;

  return (
    <>
      <g stroke="var(--sub)" fill="var(--dark)">
        <path d="M129 78V40H201L221 60V78" />
        <path className={s.sheet} d="M129 78V200H221V78" />
        <path d="M201 40V60H221" fill="var(--metal)" />
        <path d="M129 78H221" stroke="var(--wire)" />
      </g>
      <text x="144" y="61" textAnchor="start" fontSize="13.5" fontWeight="600">
        LOOM
      </text>
      {sources.map(([name, label, style, slot, first, second], i) => {
        const y = 39 + 54 * i;
        const bend = i === 0 || i === 3 ? 113 : 100;
        const route = `M${start} ${y}H${bend}V`;
        const wire = `${route}${slot}H129`;
        const raised =
          name === "workflow" ? `${route}${slot - 44}H129` : undefined;
        return (
          <g key={name} className={style}>
            <g className={s.source}>
              <Glyph name={name} x={zh ? 28 : 17} y={y} size={zh ? 22 : 18} />
              <text x={zh ? 60 : 59} y={y} fontSize={zh ? 11.75 : 10.5}>
                {label}
              </text>
            </g>
            <rect
              className={s.port}
              x={start - 2}
              y={y - 2}
              width="4"
              height="4"
              fill="var(--wire)"
            />
            <path
              className={s.connection}
              pathLength="1"
              d={raised ?? wire}
              style={
                raised
                  ? ({
                      "--first": `path("${wire}")`,
                      "--second": `path("${raised}")`,
                    } as CSSProperties)
                  : undefined
              }
            />
            <g className={s.entry}>
              <rect
                x="126"
                y={slot - 3}
                width="6"
                height="6"
                fill="var(--signal)"
              />
              <Glyph
                name={name}
                x={150}
                y={slot}
                size={16}
                color="var(--signal)"
              />
              <g className={s.lines}>
                <rect x="165" y={slot - 6} width={first} height="4" />
                <rect
                  x="165"
                  y={slot + 3}
                  width={second}
                  height="3"
                  fill="var(--sub)"
                />
              </g>
            </g>
          </g>
        );
      })}
    </>
  );
}
