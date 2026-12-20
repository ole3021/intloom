import s from "./composition.module.css";
import { Glyph } from "./glyph.tsx";

export function CompositionVisual() {
  return (
    <>
      <rect
        x="16"
        y="17"
        width="208"
        height="206"
        fill="var(--dark)"
        stroke="var(--sub)"
        strokeWidth="1.25"
      />
      <Glyph name="box" x={35} y={34} size={18} />
      <text x="71" y="35" fontSize="13.5" fontWeight="600">
        Loom
      </text>
      <path d="M16 51H224" stroke="var(--wire)" />

      <g className={s.direct} fill="none">
        <path
          className={s.stem}
          d="M120 51V61H120V96"
          stroke="var(--wire)"
          strokeDasharray="3 3"
        />
        <path
          d="M120 51V61H120V96"
          className={s.retract}
          stroke="var(--signal)"
          pathLength="1"
          strokeWidth="1.45"
        />
      </g>

      <g className={s.expanded}>
        <path
          d="M120 51V67M77 101V122"
          stroke="var(--wire)"
          strokeDasharray="3 3"
        />
        <g className={s.workflow}>
          <rect x="31" y="67" width="178" height="34" stroke="currentColor" />
          <Glyph name="workflow" x={75} y={84} size={21} />
          <text x="131" y="85" fontSize="13" fontWeight="600" fill="var(--ink)">
            Workflow
          </text>
        </g>
        <g className={s.code}>
          <rect
            x="148"
            y="135"
            width="61"
            height="60"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <Glyph name="code" x={178} y={156} size={22} />
          <text
            x="178"
            y="179"
            fontSize="12.5"
            fontWeight="600"
            fill="var(--ink)"
          >
            Code
          </text>
        </g>
        <g className={s.handoff} fill="none">
          <path d="M123 165H148" stroke="var(--wire)" strokeDasharray="3 3" />
          <path
            d="M140 160L146 165L140 170"
            stroke="currentColor"
            strokeWidth="1.45"
          />
        </g>
        <g stroke="var(--signal)" strokeWidth="1.45">
          <path className={s.entry} d="M120 51V67" pathLength="1" />
          <path className={s.dispatch} d="M77 101V122" pathLength="1" />
          <path className={s.run} d="M123 165H148" pathLength="1" />
        </g>
        <rect
          className={s.packet}
          x="-2.5"
          y="-2.5"
          width="5"
          height="5"
          fill="var(--signal)"
        />
      </g>

      <circle cx="120" cy="51" r="2.6" fill="var(--signal)" />
      <g className={s.agent}>
        <rect
          x="31"
          y="122"
          width="92"
          height="86"
          stroke="currentColor"
          strokeWidth="1.25"
        />
        <Glyph name="agent" x={52} y={139} size={19} />
        <path d="M31 155H123" stroke="currentColor" />
        <Glyph name="skill" x={52} y={170} size={16} />
        <Glyph name="tool" x={52} y={193} size={16} />
        <g fill="var(--ink)">
          <text x="88" y="140" fontSize="13" fontWeight="600">
            Agent
          </text>
          <text x="87" y="171">
            Skill
          </text>
          <text x="87" y="194">
            Tools
          </text>
        </g>
      </g>
    </>
  );
}
