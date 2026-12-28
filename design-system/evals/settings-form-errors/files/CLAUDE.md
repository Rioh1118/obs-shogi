## デザインシステム
- UI、SCSS、画面の文言を作成または変更する前に、obs-shogi-design-system スキルを使用する。
- 色、余白、角丸、文字の大きさ、太さ、影には、`src/index.scss` の名前（`index.$font-body` など）だけを使用する。hex、rgb()、px の値を直接記載しない。
- スタイルは、コンポーネントごとの .scss に記載する。Tailwind、CSS-in-JS、CSS Modules を使用しない。
- 既存のコンポーネント（`src/shared/ui/`）を使用する。新しいコンポーネントまたはトークンが必要な場合は、作成する前に質問する。
- 盤、駒台、駒は実物の画像で、トークンの対象に含めない。
