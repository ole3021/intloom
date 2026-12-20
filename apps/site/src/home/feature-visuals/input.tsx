import { Glyph } from "./glyph.tsx";
import s from "./input.module.css";

const track = "M21 205H97M143 205H219";
const triangle = "M98 130L108 147H88Z";

export function InputVisual() {
  return (
    <>
      <g className={s.question}>
        <Glyph name="agent" x={34} y={53} size={29} />
        <path d="M65 23H219V83H65V60L56 53L65 46Z" fill="var(--dark)" />
      </g>
      <rect x="80" y="44" width="18" height="18" fill="var(--sub)" />
      <circle cx="184" cy="53" r="10" fill="var(--sub)" />
      <path className={s.gap} d="M141 39L156 65H126Z" strokeDasharray="3 2" />

      <g className={s.choices}>
        <path d="M21 109H175V132L184 139L175 146V169H21Z" fill="var(--dark)" />
        <Glyph name="user" x={206} y={139} size={28} />
        <g fill="var(--metal)" stroke="var(--wire)" strokeWidth="1.1">
          <rect x="37" y="122" width="34" height="34" />
          <rect className={s.selected} x="81" y="122" width="34" height="34" />
          <rect x="125" y="122" width="34" height="34" />
        </g>
        <g fill="var(--dark)" stroke="var(--ink)" strokeWidth="1.3">
          <circle cx="54" cy="139" r="8" stroke="var(--sub)" />
          <path className={s.selected} d={triangle} />
          <rect x="134" y="131" width="16" height="16" stroke="var(--sub)" />
        </g>
      </g>
      <path
        className={s.cursor}
        d="M0 0L3 16L7 11L12 18L15 16L10 9H17Z"
        stroke="var(--dark)"
      />
      <path
        className={s.reply}
        d={triangle}
        stroke="var(--signal)"
        fill="var(--signal)"
        strokeWidth="1.25"
      />

      <g strokeWidth="10" strokeDasharray="6 4">
        <path d={track} stroke="var(--wire)" />
        <path className={s.progress} d={track} stroke="var(--signal)" />
      </g>
      <g className={s.status}>
        <circle cx="120" cy="205" r="15" strokeWidth="1.25" />
        <path
          className={s.pause}
          d="M117 199V211M123 199V211"
          strokeWidth="2.4"
        />
        <path
          className={s.play}
          d="M116 199L126 205L116 211Z"
          fill="var(--signal)"
        />
      </g>
    </>
  );
}
