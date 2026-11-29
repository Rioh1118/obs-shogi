type Props = {
  text: string;
  /** 当たった字の、`text` の上の位置（UTF-16 の単位で、字の頭） */
  marks?: ReadonlySet<number>;
};

/**
 * 当たった字を `<strong>` で囲んで出す。
 *
 * `<mark>` にしない。ブラウザの既定の黄色い塗りと黒い字が付き、消すには色を書き直すことになる。
 *
 * 字はコードポイントで歩く。UTF-16 の単位で切ると、サロゲートの対が割れて字が化ける。
 */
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
