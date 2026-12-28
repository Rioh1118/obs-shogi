type Props = {
  text: string;
  marks?: ReadonlySet<number>;
};

export default function MarkedText({ text, marks }: Props) {
  if (!marks || marks.size === 0) return <>{text}</>;

  const parts: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const ch of text) {
    const marked = marks.has(at);
    const last = parts[parts.length - 1];
    if (last && last.marked === marked) last.text += ch;
    else parts.push({ text: ch, marked });
    at += ch.length;
  }

  return (
    <>
      {parts.map((p, i) =>
        p.marked ? (
          <strong key={i} className="file-search__mark">
            {p.text}
          </strong>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
