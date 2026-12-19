/** Agents answer in light Markdown. This is other people's text: it only ever becomes React text
    nodes, never HTML, and links are left as plain words. */
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((piece, i) => {
    if (/^\*\*[^*]+\*\*$/.test(piece)) return <strong key={i}>{piece.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(piece)) return <code key={i} className="rounded bg-muted px-1 font-mono text-[0.93em]">{piece.slice(1, -1)}</code>;
    return piece;
  });
}
const isRow = (line: string) => line.trim().startsWith("|");
const isBullet = (line: string) => /^\s*[-*]\s+/.test(line);

export function Reply({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const start = i;
    const line = lines[i];
    if (!line.trim()) {
      i++;
    } else if (/^-{3,}$/.test(line.trim())) {
      blocks.push(<hr key={start} />);
      i++;
    } else if (isRow(line)) {
      while (i < lines.length && isRow(lines[i])) i++;
      const [head, ...body] = lines
        .slice(start, i)
        .map((row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()))
        .filter((cells) => !cells.every((c) => /^:?-+:?$/.test(c)));
      if (head) {
        blocks.push(
          <div key={start} tabIndex={0} role="region" aria-label="Table in the reply" className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="border-b">{head.map((c, n) => <th key={n} scope="col" className="py-1.5 pr-4 font-medium">{inline(c)}</th>)}</tr></thead>
              <tbody>{body.map((row, r) => <tr key={r} className="border-b last:border-0">{row.map((c, n) => <td key={n} className="py-1.5 pr-4 align-top">{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>,
        );
      }
    } else if (isBullet(line)) {
      while (i < lines.length && isBullet(lines[i])) i++;
      blocks.push(<ul key={start} className="list-disc space-y-1 pl-5">{lines.slice(start, i).map((item, n) => <li key={n}>{inline(item.replace(/^\s*[-*]\s+/, ""))}</li>)}</ul>);
    } else {
      blocks.push(<p key={start}>{inline(line)}</p>);
      i++;
    }
  }
  return <div className="grid max-w-[75ch] gap-2 leading-relaxed wrap-anywhere">{blocks}</div>;
}
