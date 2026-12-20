const symbols = {
  agent:
    "M4 7H20V20H4ZM12 7V3M9 3H15M8 11V14M16 11V14M9 17H15M1 12V16M23 12V16",
  skill: "M12 2L20 6V12Q20 19 12 22Q4 19 4 12V6ZM8 12l3 3 5-6",
  tool: "M20 4L16 8L13 5L16 2Q8 1 9 10L2 17Q1 19 3 21T7 21L14 14Q23 15 22 5Z",
  code: "M7 6L1 12L7 18M17 6L23 12L17 18M14 3L10 21",
  workflow:
    "M2 3H10V10H2ZM14 14H22V21H14ZM6 10V18H11M13 6H18V11M15 8L18 11L21 8",
  user: "M17 8A5 5 0 1 1 7 8A5 5 0 1 1 17 8ZM3 22V20Q3 15 12 15T21 20V22",
  file: "M4 2H14L20 8V22H4ZM14 2V8H20M8 12H16M8 16H14",
  box: "M2 6L12 1L22 6V18L12 23L2 18ZM2 6L12 11L22 6M12 11V23M7 3.5L17 8.5V13",
  book: "M12 6Q8 3 1 4V19Q8 18 12 21Q16 18 23 19V4Q16 3 12 6V21",
  branch:
    "M9 5A3 3 0 1 1 3 5A3 3 0 1 1 9 5ZM9 19A3 3 0 1 1 3 19A3 3 0 1 1 9 19ZM6 8V16M9 19H14Q18 19 18 15V5M14 9L18 5L22 9",
};

type GlyphProps = {
  name: keyof typeof symbols;
  x: number;
  y: number;
  size: number;
  color?: string;
};

export function Glyph({ name, x, y, size, color }: GlyphProps) {
  return (
    <path
      d={symbols[name]}
      transform={`translate(${x} ${y}) scale(${size / 24}) translate(-12 -12)`}
      fill="none"
      stroke={color ?? "currentColor"}
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
