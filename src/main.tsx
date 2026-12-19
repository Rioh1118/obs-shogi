/*
  同梱する書体。**読み込む face を綴りで固定する。**

  - `latin` のサブセットだけを取る。この3書体が描くのは看板の "obs" / "shogi"、
    起動画面の "Loading"、解析ペインの時計の数字だけで、日本語の字形は使わない
    （日本語は OS の書体。`src/index.scss` の `$font-sans`）
  - **weight を増やさない。** SCSS 側には 500 / 600 / 800 の指定があるが、
    対応する face を読み込んでいないので現に隣へ落ちている。ここへ face を足すと
    見た目が変わる
  - 可変フォント版（`@fontsource-variable/*`）は使わない。latin だけなら
    静的サブセットのほうが小さい

  **`index.html` から `<link>` で読まない。** 配布物の CSP が外部オリジンを落とすので、
  dev でだけ効く指定になる。**`.scss` からも読まない。**
  `knip.json` の `project` は `ts,tsx` だけなので、依存が未使用と判定される。
*/
import "@fontsource/orbitron/latin-700.css";
import "@fontsource/zen-kaku-gothic-antique/latin-700.css";
import "@fontsource/lato/latin-400.css";

import { createRoot } from "react-dom/client";
import { startApp } from "@/app/boot.tsx";
import { blockDefaultContextMenu } from "@/app/defaultContextMenu.ts";
import { loadOxshogi } from "@/shared/lib/shogi/oxshogi.ts";

blockDefaultContextMenu(window);
void startApp(createRoot(document.getElementById("root")!), loadOxshogi);
