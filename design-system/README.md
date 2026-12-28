# デザインシステム

製品の画面の、トークン、コンポーネント、パターン、文言の規則を定義するディレクトリである。Claude Code のスキルとしても使用する。

## 最初に読む文書

- 画面を作成または変更する場合: `SKILL.md`
- デザインシステムを保守する場合: `CLAUDE.md`
- 製品がトークンを読み込む方法: `docs/consumer-claude-md.md`
- 構造と外観を決定した理由: `decisions/README.md`

## 準備

```bash
npm ci
npx playwright install chromium
npm run ds:build
npm run ds:check
```

`npm run ds:check` に合格すると、準備は完了である。
