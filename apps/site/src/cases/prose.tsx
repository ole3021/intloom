export function prose(text: string) {
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(
    /「[^「」]{1,12}」|\d{1,2} 月 \d{1,2} 日|\d+(?:\.\d+)?%/g,
  )) {
    parts.push(
      text.slice(start, match.index),
      <span key={match.index} className="case-phrase">
        {match[0]}
      </span>,
    );
    start = match.index + match[0].length;
  }
  parts.push(text.slice(start));
  return parts;
}
