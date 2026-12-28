import { Fragment } from "react";

const BREAK_AFTER = /(?<=[/\\_\-.])/;

/** パスとファイル名を、`/`、`\`、`_`、`-`、`.` の後で改行できるように表示する。 */
function SoftBreakText({ text }: { text: string }) {
  return (
    <>
      {text.split(BREAK_AFTER).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}

export default SoftBreakText;
