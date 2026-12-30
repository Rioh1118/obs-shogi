//! 棋譜に、索引に追加する内容があるかどうかの判定。

use oxshogi::{Color, MoveOrSpecialMove, Position, Record, Square};

/// 索引に追加する内容がない場合に `true` を返す。
///
/// 指し手、見出し、開始局面のコメントがなく、開始局面が平手または駒がない局面である棋譜が該当する。
/// 特殊な手だけがある棋譜も該当する。
pub(super) fn says_nothing(record: &Record) -> bool {
    let metadata = record.metadata();
    moves_played(record) == 0
        && metadata.standard_metadata_keys().next().is_none()
        && metadata.custom_metadata_keys().next().is_none()
        && record.first().comment().is_empty()
        && is_hirate_or_empty(record.initial_position())
}

/// 本譜と全部の変化にある指し手の数を返す。特殊な手は数えない。
pub(super) fn moves_played(record: &Record) -> usize {
    record
        .iter()
        .filter(|node| matches!(node.recorded_move(), MoveOrSpecialMove::Move(_)))
        .count()
}

fn is_hirate_or_empty(position: &Position) -> bool {
    let no_piece_on_board = || {
        Square::ALL
            .iter()
            .all(|square| position.board().at(*square).is_none())
    };
    let no_piece_in_hand = || {
        [Color::Black, Color::White]
            .into_iter()
            .all(|color| position.hand(color).counts().iter().all(|(_, n)| *n == 0))
    };
    *position == Position::new() || (no_piece_on_board() && no_piece_in_hand())
}
