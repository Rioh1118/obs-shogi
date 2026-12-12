//! エンジンのレイヤの宣言だけを置く。レイヤごとに何を決めるかは `tests/layering.rs` の `LAYERS` が持つ。

pub mod analysis_events; // 検討の出来事の宛先の trait
pub mod analysis_start; // 検討のエンジンを起こして設定を送る手順
pub mod analyzer; // 検討のエンジンの起動と探索
pub mod binding; // 評価関数・定跡の流し先を申告から決める
pub mod bridge; // 検討のセッション
pub mod candidates; // info 行を候補手の一覧へ集約し、途中経過を送る間隔を決める
pub mod child; // 子プロセスと標準入出力
pub mod commands; // Tauri コマンドの入口
pub mod eval_arch; // 評価関数ファイルの先頭の型
pub mod game; // 対局
pub mod launchable; // OS がこのファイルを起動させるか
pub mod logging; // ログの文字列の部品、間引き、予算
pub mod mate_search; // 詰み探索
pub mod option_labels; // オプションの画面の名前（日本語）と分類
pub mod option_line; // USI の option 行を定義に写す
pub mod pool; // 使っていないプロセスを待機させ、同じ重い鍵の借り手へ貸す
pub mod probe; // 申告だけを取る
pub mod protocol; // USI プロトコル
pub mod registry; // 起動済みプロセスのレジストリ
pub mod setup; // 設定を送って使える状態にするレイヤ
pub mod start_failure; // 起動の失敗を種類に分ける
pub mod start_input; // 起動に渡す利用者の選択と、その検査
pub mod state; // Tauri コマンドが共有する持ち物
pub mod types;
pub mod usi_machine; // 1本のプロセスとの USI の状態と判定（IO と時計を持たない）
