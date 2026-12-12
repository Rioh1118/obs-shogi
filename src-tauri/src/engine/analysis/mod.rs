//! 検討と詰み探索のレイヤの宣言だけを置く。レイヤごとに何を決めるかは `tests/layering.rs` の `LAYERS` が持つ
//! （`analysis::start` のように、このディレクトリの中も層に割る）。

pub mod analyzer; // 検討のエンジン1本とセッション。始める・止める・貸すの判断
pub mod coordinator; // 検討と詰み探索の排他、出来事を流すこと、起動の失敗の分類
pub mod events; // 検討の出来事の宛先の trait
pub mod mate_search; // 詰み探索
pub mod start; // 検討と詰み探索のエンジンを起こして設定を送る手順
