//! 棋譜の本譜と変化を順に処理して、局面のキーと位置を取得する処理。処理の順序と、指し手の適用を隠蔽する。

use std::fmt;

use oxshogi::{
    DoMoveOption, Move, MoveFrom, MoveOrSpecialMove, Node, PieceType, Position, Record,
    SpecialMove, SpecialMoveType,
};
use thiserror::Error;

use crate::search::position::position_key::key_of;
use crate::search::store::positions::FilePositions;
use crate::search::types::{CursorLite, ForkPointer};

/// 棋譜の本譜と全部の変化の局面と、処理を終了した手順。
#[derive(Debug, Default)]
pub(super) struct Walked {
    pub(super) positions: FilePositions,
    pub(super) stopped: Vec<UnplayableMove>,
}

/// 指せない手があるので、処理を終了した手順。`Display` の文を、画面に表示する。
#[derive(Debug, Clone)]
pub(super) struct UnplayableMove {
    /// 指せない手の位置。`tesuu` は、その手の手数である。`tesuu` 手目より前の局面は、索引に追加している
    pub(super) cursor: CursorLite,
    pub(super) reason: Unplayable,
}

impl fmt::Display for UnplayableMove {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.cursor.fork_pointers.last() {
            None => f.write_str("本譜の")?,
            Some(fork) => write!(
                f,
                "{}手目から分かれた変化{}の",
                fork.te,
                fork.fork_index + 1
            )?,
        }
        write!(
            f,
            "{}手目に、その局面では指せない手があります。\
             この手順はそこで打ち切られるので、より先の局面は検索に出ません。\
             棋譜を開いてその手を確認してください。直して保存すれば索引に入り直します",
            self.cursor.tesuu
        )
    }
}

/// 指し手を局面に適用できない理由。英語の内部の文なので、画面に表示しないで、ログに出力する。
///
/// 王手を放置する手と二歩は、適用できる手として扱う。
#[derive(Debug, Clone, Copy, Error, PartialEq, Eq)]
pub(super) enum Unplayable {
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

/// これから処理する手順。
struct Line<'a> {
    node: Node<'a>,
    /// `node` の手を指す前の局面
    position: Position,
    forks: Vec<ForkPointer>,
    /// `node` の代わりに選択できる変化を、処理していないかどうか
    has_unwalked_variations: bool,
}

/// 棋譜の本譜と全部の変化の局面を取得する。
///
/// 開始局面は、手数0の局面として必ず含める。変化は、分岐する手の前に処理する。
/// 棋譜を表示する処理が表示しない特殊な手（封じ手、不戦勝など）と、その後の手は含めない。
/// 指せない手がある場合は、その手順だけを終了して、他の変化の処理を続ける。
pub(super) fn walk(record: &Record) -> Walked {
    let mut walked = Walked::default();
    let initial = record.initial_position();
    walked.positions.push(0, &[], key_of(initial));

    let mut lines: Vec<Line<'_>> = record
        .first()
        .next()
        .map(|node| Line {
            node,
            position: initial.clone(),
            forks: Vec::new(),
            has_unwalked_variations: true,
        })
        .into_iter()
        .collect();
    while let Some(line) = lines.pop() {
        walk_until_a_fork(line, &mut lines, &mut walked);
    }
    walked
}

/// `line` を、変化がある手、または手順の最後まで処理する。
///
/// 変化がある手では、その手から後の手順と、全部の変化を、変化を先に取り出す順序で `lines` に追加する。
fn walk_until_a_fork<'a>(mut line: Line<'a>, lines: &mut Vec<Line<'a>>, walked: &mut Walked) {
    loop {
        let node = line.node;
        if is_hidden_from_the_viewer(&node) {
            return;
        }
        let tesuu = node.ply() as u32;

        if line.has_unwalked_variations {
            let variations: Vec<Line<'a>> = visible_variations(node)
                .zip(0..)
                .map(|(variation, fork_index)| {
                    let mut forks = line.forks.clone();
                    forks.push(ForkPointer {
                        te: tesuu,
                        fork_index,
                    });
                    Line {
                        node: variation,
                        position: line.position.clone(),
                        forks,
                        has_unwalked_variations: false,
                    }
                })
                .collect();
            if !variations.is_empty() {
                line.has_unwalked_variations = false;
                lines.push(line);
                lines.extend(variations.into_iter().rev());
                return;
            }
        }

        if let MoveOrSpecialMove::Move(played) = node.recorded_move() {
            if let Err(reason) = play(&mut line.position, *played) {
                walked.stopped.push(UnplayableMove {
                    cursor: CursorLite {
                        tesuu,
                        fork_pointers: line.forks,
                    },
                    reason,
                });
                return;
            }
        }
        walked
            .positions
            .push(tesuu, &line.forks, key_of(&line.position));

        match node.next() {
            Some(next) => line.node = next,
            None => return,
        }
        line.has_unwalked_variations = true;
    }
}

fn visible_variations(node: Node<'_>) -> impl Iterator<Item = Node<'_>> {
    std::iter::successors(node.branch(), |variation| variation.branch())
        .filter(|variation| !is_hidden_from_the_viewer(variation))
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

fn play(position: &mut Position, played: Move) -> Result<(), Unplayable> {
    refuse_unplayable(position, played)?;
    // oxshogi の `Position::do_move` は、`ignore_validation` が偽の場合、王手を放置する手と二歩を適用しない。
    position.do_move(
        played,
        DoMoveOption {
            ignore_validation: true,
        },
    );
    Ok(())
}

fn refuse_unplayable(position: &Position, played: Move) -> Result<(), Unplayable> {
    let (board, side) = (position.board(), position.color());
    let on_destination = board.at(played.to());
    match played.from() {
        MoveFrom::Square(from) => {
            let piece = board
                .at(from)
                .filter(|piece| piece.color() == side)
                .ok_or(Unplayable::NoPieceToMove)?;
            match on_destination {
                Some(taken) if taken.color() == side => Err(Unplayable::CapturesOwnPiece),
                Some(taken) if taken.kind() == PieceType::King => Err(Unplayable::CapturesKing),
                _ if played.promote() && !piece.is_promotable() => Err(Unplayable::CannotPromote),
                _ => Ok(()),
            }
        }
        MoveFrom::Drop(kind) => {
            if position.hand(side).count(kind) <= 0 || played.promote() {
                Err(Unplayable::NotInHand)
            } else if on_destination.is_some() {
                Err(Unplayable::DropOnOccupiedSquare)
            } else {
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::position::position_key::PositionKey;
    use test_support::kifu::one_move_kif;

    fn build_jkf(text: &str) -> Walked {
        let record = oxshogi::import_jkf_string(text).expect("題材の JKF が読めること");
        walk(&record)
    }

    #[test]
    fn the_warning_names_the_move_the_builder_stopped_at() {
        let built = build_jkf(
            r#"{"header":{},"moves":[{},
                {"move":{"from":{"x":7,"y":7},"to":{"x":7,"y":6},"piece":"FU","color":0}},
                {"move":{"from":{"x":2,"y":7},"to":{"x":2,"y":6},"piece":"FU","color":0}}]}"#,
        );

        assert_eq!(
            built.stopped.len(),
            1,
            "警告が1件でない: {:?}",
            built.stopped
        );
        assert_eq!(
            built.stopped[0].cursor.tesuu, 2,
            "指せなかったのは2手目なのに {} と言っている",
            built.stopped[0].cursor.tesuu
        );
        assert!(
            built.stopped[0].to_string().contains("2手目"),
            "文言が2手目を指していない: {}",
            built.stopped[0]
        );
        assert!(
            built.stopped[0]
                .reason
                .to_string()
                .contains("no piece of the side to move"),
            "動かす駒の照合で断っていない: {}",
            built.stopped[0].reason
        );
        let tesuu = tesuu_of(&built);
        assert!(
            !tesuu.contains(&2),
            "指せなかった手が索引に入っている: {tesuu:?}"
        );
    }

    #[test]
    fn the_first_move_is_tesuu_one() {
        let built = build(&one_move_kif("平手"));

        let tesuu = tesuu_of(&built);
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

    fn build(text: &str) -> Walked {
        let record = oxshogi::import_kif(text)
            .expect("題材の KIF が読めること")
            .record;
        walk(&record)
    }

    fn tesuu_of(walked: &Walked) -> Vec<u32> {
        walked.positions.iter().map(|(_, c)| c.tesuu).collect()
    }

    fn visits(walked: &Walked) -> Vec<(u32, Vec<(u32, u32)>)> {
        walked
            .positions
            .iter()
            .map(|(_, c)| {
                let forks = c.fork_pointers.iter().map(|p| (p.te, p.fork_index));
                (c.tesuu, forks.collect())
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

        assert_eq!(play(&mut position, captures), Err(Unplayable::CapturesKing));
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

        assert_eq!(
            built.stopped.len(),
            1,
            "警告が1件でない: {:?}",
            built.stopped
        );
        assert_eq!(
            built.stopped[0].cursor.fork_pointers.len(),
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

        let keys: Vec<PositionKey> = built.positions.iter().map(|(k, _)| k).collect();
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
    fn the_warning_names_the_move_that_could_not_be_played() {
        let warn = UnplayableMove {
            cursor: CursorLite {
                tesuu: 30,
                fork_pointers: vec![],
            },
            reason: Unplayable::NoPieceToMove,
        };
        let message = warn.to_string();

        assert!(
            message.contains("30手目"),
            "指せなかった手そのものを言っていない: {message}"
        );
        assert!(
            message.contains("本譜"),
            "どの手順かを言っていない: {message}"
        );
        assert!(
            !message.contains("side to move"),
            "内部の理由が画面に出る: {message}"
        );
        assert!(
            message.contains("ください"),
            "次に何をすればよいかが無い: {message}"
        );
    }

    #[test]
    fn the_warning_names_the_innermost_variation() {
        let warn = UnplayableMove {
            cursor: CursorLite {
                tesuu: 25,
                fork_pointers: vec![
                    ForkPointer {
                        te: 10,
                        fork_index: 0,
                    },
                    ForkPointer {
                        te: 20,
                        fork_index: 1,
                    },
                ],
            },
            reason: Unplayable::NoPieceToMove,
        };
        let message = warn.to_string();

        assert!(
            message.contains("20手目から分かれた変化2"),
            "一番内側の分岐点を言っていない: {message}"
        );
        assert!(
            !message.contains("10手目"),
            "外側の分岐点で利用者を別の場所へ送っている: {message}"
        );
        assert!(
            message.contains("25手目"),
            "指せなかった手を言っていない: {message}"
        );
    }

    #[test]
    fn deeply_nested_variations_do_not_exhaust_the_stack() {
        const DEPTH: usize = 3_000;
        let moves = ["３八飛(28)", "７二飛(82)", "２八飛(38)", "８二飛(72)"];
        let mut text = "手合割：平手\n手数----指手---------消費時間--\n   1 投了\n".to_owned();
        for ply in 1..=DEPTH {
            let played = moves[(ply - 1) % moves.len()];
            text += &format!("\n変化：{ply}手\n   {ply} {played}\n   {} 投了\n", ply + 1);
        }

        let built = build(&text);

        assert!(built.stopped.is_empty(), "{:?}", built.stopped.first());
        let deepest = visits(&built)
            .into_iter()
            .map(|(_, forks)| forks.len())
            .max();
        assert_eq!(deepest, Some(DEPTH));
    }
}
