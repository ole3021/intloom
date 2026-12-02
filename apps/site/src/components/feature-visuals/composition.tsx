import {
  IconRobot as Bot,
  IconNotebook as Notebook,
  IconTools as ToolKit,
} from "@tabler/icons-react";
import type { CSSProperties } from "react";
import s from "./visuals.module.css";

const parts = [
  { label: "Skill", Icon: Notebook, x: 52, dx: -12 },
  { label: "Tool", Icon: ToolKit, x: 123, dx: 12 },
] as const;

export function CompositionVisual({ zh }: { zh: boolean }) {
  return (
    <>
      <rect className={s.plate} x="42" y="45" width="156" height="147" rx="3" />
      <path className={s.guide} d="M42 161h156M31 100h11m156 0h11" />
      <circle className={s.contact} cx="30" cy="100" r="2.5" />
      <circle className={s.contact} cx="210" cy="100" r="2.5" />
      <Bot className={s.glyph} x="88" y="59" size={22} />
      <text className={s.name} x="115" y="75">
        Agent
      </text>
      <path className={s.guide} d="M120 84v12M84 108V96h72v12" />
      {parts.map(({ label, Icon, x, dx }) => (
        <g key={label} transform={`translate(${x} 108)`}>
          <g
            className={s.assemble}
            style={{ "--dx": `${dx}px`, "--dy": "8px" } as CSSProperties}
          >
            <rect className={s.tile} width="65" height="45" rx="2" />
            <Icon className={s.glyph} x="23" y="4" size={19} />
            <text className={s.label} x="32.5" y="37" textAnchor="middle">
              {label}
            </text>
          </g>
        </g>
      ))}
      <text className={s.small} x="55" y="180">
        {zh ? "行程规划" : "TRIP PLANNER"}
      </text>
      <g className={s.seal}>
        <path className={s.accent} d="m167 175 4 4 8-9" />
        <circle className={s.contact} cx="186" cy="176" r="2" />
      </g>
    </>
  );
}
