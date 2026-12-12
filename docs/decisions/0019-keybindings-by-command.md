# ADR-0019: キーの割り当ては、既定との差分だけを `keybindings.json` に書く形で公開する

- 日付: 2026-12-06（2026-12-12 に「なぜ」だけへ縮めた）

利用者の割り当ては、設定ディレクトリの `keybindings.json` に、既定に足す件と `-` で外す件だけを書く（VS Code の `keybindings.json` と同じ形。`research/file-search/vscode.md` の A5-10〜A5-12）。
このファイルは利用者が手で書いて別の機械へ持っていくので、形を変えても戻せない。欄を変えるときは `version` を上げて古い版を読み続け、書かれたファイルは消さない。
受け方と既定の割り当ては `docs/spec/features/keybindings.md` が持つ。
