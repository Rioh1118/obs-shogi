//! 棋譜の本譜と変化を順に処理して、局面のキーと位置を取得する処理。処理の順序と、指し手の適用を隠蔽する。

use std::sync::Arc;

use oxshogi::{
    DoMoveOption, Move, MoveFrom, MoveOrSpecialMove, Node, PieceType, Position, Record,
    SpecialMove, SpecialMoveType,
};
use thiserror::Error;

use crate::search::index::build_report::{BuildError, BuildWarn};
use crate::search::position::position_key::{key_of, PositionKey};
use crate::search::store::node_table::{NodeTable, NodeTableBuilder};
use crate::search::types::{CursorLite, FileId, ForkPointer, Gen, NodeId, Occurrence};

/// 指せない手を検出した場合の処理の方法。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildPolicy {
    /// 指せない手がある手順だけを終了して、`BuildWarn` を追加する。それより前の局面と、他の変化は追加する
    Loose,
    /// 棋譜の全体を `BuildError` にする。
    Strict,
}

/// 1つの棋譜の全部の局面。`entries` の `NodeId` は、同じ値の `node_table` だけで使用できる。
#[derive(Debug)]
pub struct IndexedFile {
    pub entries: Vec<(PositionKey, Occurrence)>,
    pub node_table: Arc<NodeTable>,
    pub warns: Vec<BuildWarn>,
}

#[derive(Debug)]
struct IndexBuilder {
    file_id: FileId,
    gen: Gen,
    policy: BuildPolicy,
    node_table: NodeTableBuilder,
    entries: Vec<(PositionKey, Occurrence)>,
    warns: Vec<BuildWarn>,
}

impl IndexBuilder {
    fn new(file_id: FileId, gen: Gen, policy: BuildPolicy) -> Self {
        Self {
            file_id,
            gen,
            policy,
            node_table: NodeTableBuilder::new(),
            entries: Vec::new(),
            warns: Vec::new(),
        }
    }

    fn finish(self) -> IndexedFile {
        IndexedFile {
            entries: self.entries,
            node_table: Arc::new(self.node_table.finish()),
            warns: self.warns,
        }
    }

    #[inline]
    fn push_entry(&mut self, tesuu: u32, fork_path: &[ForkPointer], key: PositionKey) {
        let node_id: NodeId = self.node_table.push_node(tesuu, fork_path);

        let occ = Occurrence {
            file_id: self.file_id,
            gen: self.gen,
            node_id,
        };

        self.entries.push((key, occ));
    }

    fn walk_line(
        &mut self,
        mut node: Node<'_>,
        mut position: Position,
        fork_path: Vec<ForkPointer>,
        walk_siblings: bool,
    ) -> Result<(), BuildError> {
        let mut first = true;
        loop {
            if is_hidden_from_the_viewer(&node) {
                return Ok(());
            }
            let tesuu = node.ply() as u32;
            if walk_siblings || !first {
                let mut fork_index = 0;
                let mut sibling = node.branch();
                while let Some(variation) = sibling {
                    if !is_hidden_from_the_viewer(&variation) {
                        let mut variation_path = fork_path.clone();
                        push_or_replace_fork(&mut variation_path, tesuu, fork_index);
                        self.walk_line(variation, position.clone(), variation_path, false)?;
                        fork_index += 1;
                    }
                    sibling = variation.branch();
                }
            }
            first = false;

            if let MoveOrSpecialMove::Move(played) = node.recorded_move() {
                if let Err(e) = play(&mut position, *played) {
                    let cursor = CursorLite {
                        tesuu,
                        fork_pointers: fork_path.clone(),
                    };
                    return match self.policy {
                        BuildPolicy::Strict => Err(BuildError::Apply { cursor, source: e }),
                        BuildPolicy::Loose => {
                            self.warns.push(BuildWarn {
                                cursor,
                                message: e.to_string(),
                            });
                            Ok(())
                        }
                    };
                }
            }
            self.push_entry(tesuu, &fork_path, key_of(&position));

            match node.next() {
                Some(next) => node = next,
                None => return Ok(()),
            }
        }
    }
}

fn is_hidden_from_the_viewer(node: &Node<'_>) -> bool {
    match node.recorded_move() {
        MoveOrSpecialMove::Special(SpecialMove::Any(_)) => true,
        MoveOrSpecialMove::Special(SpecialMove::Predefined(special)) => matches!(
            special.kind(),
            SpecialMoveType::WinByDefault | SpecialMoveType::LoseByDefault | SpecialMoveType::Try
        ),
        MoveOrSpecialMove::Move(_) => false,
    }
}

/// 棋譜の本譜と全部の変化の局面から、索引のデータを作成する。
///
/// 開始局面は、手数0の局面として必ず含める。`NodeId` は0から連続する番号である。
/// 棋譜を表示する処理が表示しない特殊な手（封じ手、不戦勝など）と、その後の手は含めない。
///
/// # エラー
///
/// `policy` が `Strict` で、指せない手がある場合に返す。
pub fn build_index_for_record(
    file_id: FileId,
    gen: Gen,
    record: &Record,
    policy: BuildPolicy,
) -> Result<IndexedFile, BuildError> {
    let initial = record.initial_position().clone();
    let mut b = IndexBuilder::new(file_id, gen, policy);
    b.push_entry(0, &[], key_of(&initial));
    if let Some(first) = record.first().next() {
        b.walk_line(first, initial, vec![], true)?;
    }
    Ok(b.finish())
}

/// 指し手を局面に適用できない理由。英語の内部の文なので、画面に表示しない。
///
/// 王手を放置する手と二歩は、適用できる手として扱う。
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ApplyError {
    #[error("no piece of the side to move on the source square")]
    NoPieceToMove,

    #[error("the move captures a piece of the side to move")]
    CapturesOwnPiece,

    #[error("the move captures a king")]
    CapturesKing,

    #[error("the piece cannot promote")]
    CannotPromote,

    #[error("no such piece in hand to drop")]
    NotInHand,

    #[error("the drop square is occupied")]
    DropOnOccupiedSquare,
}

fn play(position: &mut Position, played: Move) -> Result<(), ApplyError> {
    let board = position.board();
    match played.from() {
        MoveFrom::Square(from) => {
            let piece = board
                .at(from)
                .filter(|piece| piece.color() == position.color())
                .ok_or(ApplyError::NoPieceToMove)?;
            match board.at(played.to()) {
                Some(taken) if taken.color() == position.color() => {
                    return Err(ApplyError::CapturesOwnPiece);
                }
                Some(taken) if taken.kind() == PieceType::King => {
                    return Err(ApplyError::CapturesKing);
                }
                _ => {}
            }
            if played.promote() && !piece.is_promotable() {
                return Err(ApplyError::CannotPromote);
            }
        }
        MoveFrom::Drop(kind) => {
            if position.hand(position.color()).count(kind) <= 0 || played.promote() {
                return Err(ApplyError::NotInHand);
            }
            if board.at(played.to()).is_some() {
                return Err(ApplyError::DropOnOccupiedSquare);
            }
        }
    }
    // oxshogi の `Position::do_move` は、`ignore_validation` が偽の場合、王手を放置する手と二歩を適用しない。
    position.do_move(
        played,
        DoMoveOption {
            ignore_validation: true,
        },
    );
    Ok(())
}

#[inline]
fn push_or_replace_fork(fps: &mut Vec<ForkPointer>, te: u32, fork_index: u32) {
    if let Some(pos) = fps.iter().position(|p| p.te == te) {
        fps[pos].fork_index = fork_index;
    } else {
        fps.push(ForkPointer { te, fork_index });
    }
    fps.sort_by_key(|p| p.te);
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::kifu::one_move_kif;

    fn build_jkf(text: &str) -> IndexedFile {
        let record = oxshogi::import_jkf_string(text).expect("題材の JKF が読めること");
        build_index_for_record(1, 1, &record, BuildPolicy::Loose).expect("Loose は Err にしない")
    }

    #[test]
    fn the_warning_names_the_move_the_builder_stopped_at() {
        let built = build_jkf(
            r#"{"header":{},"moves":[{},
                {"move":{"from":{"x":7,"y":7},"to":{"x":7,"y":6},"piece":"FU","color":0}},
                {"move":{"from":{"x":2,"y":7},"to":{"x":2,"y":6},"piece":"FU","color":0}}]}"#,
        );

        assert_eq!(built.warns.len(), 1, "警告が1件でない: {:?}", built.warns);
        assert_eq!(
            built.warns[0].cursor.tesuu, 2,
            "指せなかったのは2手目なのに {} と言っている",
            built.warns[0].cursor.tesuu
        );
        assert!(
            built.warns[0].to_string().contains("2手目"),
            "文言が2手目を指していない: {}",
            built.warns[0]
        );
        assert!(
            built.warns[0]
                .message
                .contains("no piece of the side to move"),
            "動かす駒の照合で断っていない: {}",
            built.warns[0].message
        );
        let tesuu: Vec<u32> = built.node_table.nodes.iter().map(|n| n.tesuu).collect();
        assert!(
            !tesuu.contains(&2),
            "指せなかった手が索引に入っている: {tesuu:?}"
        );
    }

    #[test]
    fn the_first_move_is_tesuu_one() {
        let built = build(&one_move_kif("平手"));

        let tesuu: Vec<u32> = built.node_table.nodes.iter().map(|n| n.tesuu).collect();
        assert!(
            tesuu.contains(&0) && tesuu.contains(&1),
            "初期局面が 0、1手目が 1 になっていない: {tesuu:?}"
        );
    }

    fn kif_with_one_variation() -> &'static str {
        "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)   ( 0:01/00:00:01)\n   \
2 ３四歩(33)   ( 0:01/00:00:02)\n   \
3 ２六歩(27)   ( 0:01/00:00:03)\n\
\n変化：2手\n   \
2 ８四歩(83)   ( 0:01/00:00:02)\n   \
3 ２五歩(27)   ( 0:01/00:00:03)\n"
    }

    fn build(text: &str) -> IndexedFile {
        let record = oxshogi::import_kif(text)
            .expect("題材の KIF が読めること")
            .record;
        build_index_for_record(1, 1, &record, BuildPolicy::Loose).expect("組めること")
    }

    fn visits(built: &IndexedFile) -> Vec<(u32, Vec<(u32, u32)>)> {
        (0..built.node_table.nodes.len() as u32)
            .map(|id| {
                let c = built
                    .node_table
                    .cursor_lite(id)
                    .expect("node_id は連番なので必ず引ける");
                (
                    c.tesuu,
                    c.fork_pointers
                        .iter()
                        .map(|p| (p.te, p.fork_index))
                        .collect(),
                )
            })
            .collect()
    }

    #[test]
    fn a_variation_is_walked_before_the_move_it_replaces() {
        let built = build(kif_with_one_variation());

        assert_eq!(
            visits(&built),
            vec![
                (0, vec![]),
                (1, vec![]),
                (2, vec![(2, 0)]),
                (3, vec![(2, 0)]),
                (2, vec![]),
                (3, vec![]),
            ],
            "歩く順か分岐の位置が変わった"
        );
    }

    #[test]
    fn a_move_that_captures_a_king_is_not_played() {
        let mut position =
            Position::from_sfen("4k4/9/9/9/4K4/9/9/9/b8 w - 1").expect("局面の SFEN");
        let before = position.clone();
        let captures = position.create_move_by_usi("9i5e").expect("角が玉を取る手");

        assert_eq!(play(&mut position, captures), Err(ApplyError::CapturesKing));
        assert!(position == before, "断ったのに局面が動いた");
    }

    #[test]
    fn an_unplayable_move_in_a_variation_leaves_the_mainline_indexed() {
        let text = "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)   ( 0:01/00:00:01)\n   \
2 ３四歩(33)   ( 0:01/00:00:02)\n   \
3 ２六歩(27)   ( 0:01/00:00:03)\n\
\n変化：2手\n   \
2 ８四歩(83)   ( 0:01/00:00:02)\n   \
3 ５五角打   ( 0:01/00:00:03)\n";
        let built = build(text);

        assert_eq!(built.warns.len(), 1, "警告が1件でない: {:?}", built.warns);
        assert_eq!(
            built.warns[0].cursor.fork_pointers.len(),
            1,
            "打ち切ったのが変化の中だと言っていない"
        );

        assert_eq!(
            visits(&built),
            vec![
                (0, vec![]),
                (1, vec![]),
                (2, vec![(2, 0)]),
                (2, vec![]),
                (3, vec![]),
            ],
            "打ち切りが本譜まで巻き込んでいる"
        );
    }

    #[test]
    fn a_special_node_is_indexed_and_ends_the_line() {
        let text = "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)   ( 0:01/00:00:01)\n   \
2 投了   ( 0:01/00:00:02)\n";
        let built = build(text);

        assert_eq!(
            visits(&built),
            vec![(0, vec![]), (1, vec![]), (2, vec![])],
            "投了の節が索引に入っていない"
        );

        let keys: Vec<PositionKey> = built.entries.iter().map(|(k, _)| *k).collect();
        assert_eq!(keys[1], keys[2], "投了で局面が動いたことになっている");
    }

    #[test]
    fn an_empty_variation_takes_no_number() {
        let text = "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)   ( 0:01/00:00:01)\n   \
2 ３四歩(33)   ( 0:01/00:00:02)\n\
\n変化：2手\n\
\n変化：2手\n   \
2 ８四歩(83)   ( 0:01/00:00:02)\n";
        assert_eq!(
            visits(&build(text)),
            vec![(0, vec![]), (1, vec![]), (2, vec![(2, 0)]), (2, vec![])],
            "空の変化が番号を取っている"
        );
    }

    #[test]
    fn a_variation_the_viewer_drops_takes_no_number() {
        let text = "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)\n   \
2 ３四歩(33)\n\
\n変化：2手\n   \
2 不戦勝\n\
\n変化：2手\n   \
2 封じ手\n\
\n変化：2手\n   \
2 ８四歩(83)\n";
        assert_eq!(
            visits(&build(text)),
            vec![(0, vec![]), (1, vec![]), (2, vec![(2, 0)]), (2, vec![])],
            "画面が落とす変化が番号を取っているか、歩かれている"
        );
    }

    #[test]
    fn a_line_ends_at_a_move_the_viewer_drops() {
        let text = "手合割：平手\n\
手数----指手---------消費時間--\n   \
1 ７六歩(77)\n   \
2 封じ手\n   \
3 ３四歩(33)\n\
\n変化：3手\n   \
3 ８四歩(83)\n";
        assert_eq!(
            visits(&build(text)),
            vec![(0, vec![]), (1, vec![])],
            "画面で着けない位置を歩いている"
        );
    }

    #[test]
    fn a_second_fork_at_the_same_move_replaces_the_pointer() {
        let mut fps = vec![];
        push_or_replace_fork(&mut fps, 10, 0);
        push_or_replace_fork(&mut fps, 20, 1);
        assert_eq!(fps.len(), 2, "別の手数なら足す");

        push_or_replace_fork(&mut fps, 20, 2);
        assert_eq!(fps.len(), 2, "同じ手数で増えた");
        assert_eq!(fps[1].fork_index, 2, "置き換わっていない");

        push_or_replace_fork(&mut fps, 15, 0);
        let te: Vec<u32> = fps.iter().map(|p| p.te).collect();
        assert_eq!(te, vec![10, 15, 20], "手数の昇順になっていない");
    }
}
