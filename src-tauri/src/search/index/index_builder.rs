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

/// 指せない手に当たったとき、その1手順を捨てるか、ファイルごと諦めるか。
///
/// **索引に何が入るかを決める最大のスイッチ。**
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildPolicy {
    /// その手順だけ打ち切って [`BuildWarn`] を積む。**本番はこちらだけを使う。**
    ///
    /// **「その手順だけ」は、その線の残り全部を含む。** `walk_line` は
    /// その線を抜けるので、**指せなかった手より後ろのノードに
    /// ぶら下がる変化も歩かない**。歩き終わっているのは、その手までの本譜と、
    /// そこまでの各ノードから分かれた変化（変化は手を指す前に降りる）。
    /// `BuildWarn` の `Display` が「より先の局面は検索に出ません」と言うのは
    /// この範囲を指す
    Loose,
    /// ファイルごと [`BuildError`] にする。**本番の呼び出し側は無い。**
    /// 使うなら、`Display` が画面に出ることを先に手当てすること
    Strict,
}

#[derive(Debug)]
pub struct IndexedFile {
    /// 局面の鍵と、それが出た場所（どのファイルのどのノードか）の対。
    ///
    /// **[`crate::search::types::PositionHit`] ではない。** あちらは検索が返す形で、
    /// `cursor` を伴う。ここではまだ解決していない — `NodeTable` を引いて
    /// `cursor_lite` を通すのは `query_service` の仕事。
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

    /// `node` から始まる1本の線を、線が尽きるか指せない手に当たるまで歩く。
    ///
    /// `position` は `node` を指す前の局面。`node` の兄弟（同じ手数の別の変化）は、
    /// `walk_siblings` が真のときだけ歩く。変化の頭から歩くときは偽 — 兄弟は親の線が歩く。
    ///
    /// **変化は、それが置き換える手より先に歩く。** 逆にすると変化の中の局面が、本譜の手を
    /// 指した後の盤から作られて全部違う鍵になる。
    ///
    /// **画面に出ない手は歩かない。** 画面は tsshogi の木を JKF に書き出して開き、JKF の語の無い特殊な手
    /// （封じ手、不戦勝など。[`is_hidden_from_the_viewer`]）を書き出さない。その手で線が切れ、その手に付いた変化も
    /// 消える。その手で始まる変化は空の変化になり、画面が落とす（`sanitizeJkf`）。索引が歩くと、
    /// 画面で着けない位置が当たりになる。
    ///
    /// 位置の `fork_index` は、画面が落とす変化を除いて、本譜の次から 0 番と数える。
    /// 落とす変化に番号を振ると、同じ変化に画面と別の番号が付き、当たりから別の局面へ移る。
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
            // 特殊な手（投了など）は局面を動かさないので、鍵は直前と同じ。節としては入れる
            self.push_entry(tesuu, &fork_path, key_of(&position));

            match node.next() {
                Some(next) => node = next,
                None => return Ok(()),
            }
        }
    }
}

/// 画面が JKF に書き出さない手か（`walk_line` の doc）。
///
/// 画面の tsshogi は、JKF の語の無い特殊な手を書き出さない。名前だけの手（封じ手、`%MATTA` など）と、
/// tsshogi が名前だけの手として読む不戦勝・不戦敗・トライがそれに当たる。
///
/// **最大手数と引き分けは書き出す側に数える。** CSA（`%MAX_MOVES`・`%HIKIWAKE`）と JKF から読むと
/// tsshogi も決まった種類にして書き出す。KIF・KI2 の `最大手数`・`引き分け` だけは tsshogi が名前だけの手と
/// 読むので画面に出ないが、索引は形式を知らないので歩く（その変化の番号が1つずれる）。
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

/// 1つの棋譜を全分岐込みで歩いて、局面キーと出現箇所を集める
///
/// - root( tesuu=0 ) も必ず入れる（開始局面）
/// - node_id はこの関数内で 0.. の連番で採番する
/// - 画面が書き出さない特殊な手（封じ手、不戦勝など）とその後ろは歩かない。画面で着けない（`walk_line` の doc）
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

/// 指せなかった理由。**画面には出ない**（[`BuildWarn`] の `message` に入り、ログに残る）。
///
/// 木を読む oxshogi は記録された手を検査せずに指すので、ここで移行の前の索引と同じだけ検査する。
/// 検査するのは動かす駒（手番の側の駒か）・取る駒（自分の駒と玉は取れない）・成り・持駒・打つ先で、王手の放置や二歩は見ない
/// （反則の手を記録した棋譜も、そこまでの局面は索引に入れる）。手の手番は見ない。oxshogi の読み手は
/// 手番を手の並びから決めるので、木の手の手番はいつも局面の手番と同じ。
#[derive(Debug, Error, PartialEq, Eq)]
pub enum ApplyError {
    #[error("no piece of the side to move on the source square")]
    NoPieceToMove,

    #[error("the move captures a piece of the side to move")]
    CapturesOwnPiece,

    /// 王手を放置した後の玉を取る手。移行の前の索引は、取った玉を持駒に足せずここで止まっていた
    #[error("the move captures a king")]
    CapturesKing,

    #[error("the piece cannot promote")]
    CannotPromote,

    #[error("no such piece in hand to drop")]
    NotInHand,

    #[error("the drop square is occupied")]
    DropOnOccupiedSquare,
}

/// 手を検査してから指す。断ったら `position` は動いていない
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
    position.do_move(
        played,
        DoMoveOption {
            ignore_validation: true,
        },
    );
    Ok(())
}

/// 位置に「手数 `te` で `fork_index` 番の変化へ入った」を足す。同じ手数がもうあれば置き換える。
/// 並びは手数の昇順（画面の `cursorFromLite` が前提にしている）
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

    /// **組み立てから警告までを1本の題材で繋ぐ。**
    ///
    /// `BuildWarn` の `Display` を見る他のテストは `CursorLite` を手で組むので、
    /// **`BuildWarn` を作る行（`walk_line` の `Loose` のマッチアーム）を通らない**。
    /// そこを `tesuu + 1` に書き換えると他は緑のまま文言だけがずれるので、
    /// 実際に指せない手を通して番号を見る。
    ///
    /// 題材は、2手目に後手が先手の歩（2七）を動かす JKF。oxshogi の JKF の読み手は移動元に駒があれば
    /// 木へ入れるので、断るのは索引の照合（`play` の `NoPieceToMove`。手番の側の駒か）。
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
        // 断った理由を固定する。題材を変えて別の理由で落ちるようになると、
        // 上の doc が指している経路を通らないまま緑になる
        assert!(
            built.warns[0]
                .message
                .contains("no piece of the side to move"),
            "動かす駒の照合で断っていない: {}",
            built.warns[0].message
        );
        // 指せなかった手は索引に入らない。入るのは初期局面と1手目だけ
        let tesuu: Vec<u32> = built.node_table.nodes.iter().map(|n| n.tesuu).collect();
        assert!(
            !tesuu.contains(&2),
            "指せなかった手が索引に入っている: {tesuu:?}"
        );
    }

    /// `tesuu` の起点を、組み立ての側から固定する。
    ///
    /// `Display` だけを見る2本（`the_warning_names_the_move_that_could_not_be_played`
    /// と `the_warning_names_the_innermost_variation`）は `CursorLite` を手で組むので、
    /// **`walk_line` が起点を変えても緑のまま**になる。
    ///
    /// `the_warning_names_the_move_the_builder_stopped_at` も組み立てを通るが、
    /// **あちらが見るのは指せなかった手の番号**。成功した手が `tesuu = 1` から
    /// 始まることは見ていない（打ち切った先は索引に入らないので、見ようがない）。
    /// 1手指した棋譜を最後まで組んで、入った側の起点を見る。
    #[test]
    fn the_first_move_is_tesuu_one() {
        let built = build(&one_move_kif("平手"));

        let tesuu: Vec<u32> = built.node_table.nodes.iter().map(|n| n.tesuu).collect();
        assert!(
            tesuu.contains(&0) && tesuu.contains(&1),
            "初期局面が 0、1手目が 1 になっていない: {tesuu:?}"
        );
    }

    // -----------------------------------------------------------
    // 歩き方そのもの
    //
    // 上の群が見ているのは利用者に出す文言。こちらは歩く順・分岐に降りる
    // 範囲・打ち切りがどこまで及ぶかを見る。**doc が主張していることを、
    // 主張のまま置かないための群。**
    //
    // 節に付く `node_id` は push 順の連番（`build_index_for_record` の doc）なので、
    // `node_table` を順に読めば訪問の順序がそのまま見える。
    // -----------------------------------------------------------

    /// 2手目に変化が1本ある棋譜。本譜は3手、変化は2手目から2手。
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

    /// 訪れた順に `(tesuu, fork_pointers)` を並べる。`node_id` は push 順の連番。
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

    /// **変化は、それが置き換える手より先に歩かれる。**
    ///
    /// `walk_line` は節の兄弟（変化）を、その節の手を指すより前に降りる。
    /// 逆にすると、変化の中の局面が本譜の手を指した後の盤から作られて
    /// **全部違う鍵になる**（症状は検索が当たらないことだけ）。
    ///
    /// 変化の1手目は、置き換える手と**同じ手数**で始まる。
    #[test]
    fn a_variation_is_walked_before_the_move_it_replaces() {
        let built = build(kif_with_one_variation());

        assert_eq!(
            visits(&built),
            vec![
                (0, vec![]),       // 初期局面
                (1, vec![]),       // 本譜1手目
                (2, vec![(2, 0)]), // 変化の1手目。本譜の2手目より先
                (3, vec![(2, 0)]), // 変化の2手目
                (2, vec![]),       // 本譜2手目
                (3, vec![]),       // 本譜3手目
            ],
            "歩く順か分岐の位置が変わった"
        );
    }

    /// **玉を取る手は指さない。** 王手を放置した棋譜の、その次の手。
    ///
    /// 移行の前の索引は、取った玉を持駒に足せずにここで止まっていた。指すと玉の無い局面と、
    /// その先の手が索引に入り、前と鍵の集合が変わる。
    #[test]
    fn a_move_that_captures_a_king_is_not_played() {
        let mut position =
            Position::from_sfen("4k4/9/9/9/4K4/9/9/9/b8 w - 1").expect("局面の SFEN");
        let before = position.clone();
        let captures = position.create_move_by_usi("9i5e").expect("角が玉を取る手");

        assert_eq!(play(&mut position, captures), Err(ApplyError::CapturesKing));
        assert!(position == before, "断ったのに局面が動いた");
    }

    /// **変化の中で指せない手に当たっても、本譜は最後まで入る。**
    ///
    /// `BuildPolicy::Loose` の doc が言う「その手順だけ打ち切る」の範囲を見る。
    /// 打ち切りは**その線の残り全部**に及ぶが、呼び出し側の線は次へ進むので兄弟の線と本譜は生き残る。
    #[test]
    fn an_unplayable_move_in_a_variation_leaves_the_mainline_indexed() {
        // 変化の2手目に、その局面では指せない手（持っていない角を打つ）を置く。
        // oxshogi の読み手は検査せずに木へ入れるので、断るのは索引の `play`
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
                (2, vec![(2, 0)]), // 変化の1手目は入る
                // 変化の2手目は指せないので入らない
                (2, vec![]), // 本譜は続く
                (3, vec![]),
            ],
            "打ち切りが本譜まで巻き込んでいる"
        );
    }

    /// **特殊手の節も索引に入り、そこで線が止まる。**
    ///
    /// 投了は局面を動かさないので鍵は直前と同じ。それでも節としては積まれる。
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

    /// **空の変化は番号を取らない。**
    ///
    /// 手の無い `変化：` の後ろに中身のある変化が続くと、移行の前の索引は空の変化にも番号を振り、
    /// 画面（tsshogi）は詰めて数えたので、同じ変化に別の番号が付いた。木は空の変化を持たないので、
    /// 中身のある変化は最初の変化（`fork_index` 0）になる。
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

    /// **画面に出ない特殊な手で始まる変化は、番号を取らず、歩かれない。**
    ///
    /// 画面の tsshogi は、JKF の語の無い特殊な手（封じ手・不戦勝など）を JKF に書き出さないので、
    /// その手で始まる変化は空の変化になって落ちる。後ろの変化は詰めて数えられる。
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

    /// **画面に出ない特殊な手で、線は切れる。** その手の後ろの手も、その手に付いた変化も歩かない。
    ///
    /// 画面の tsshogi は JKF を書き出すとき、書き出せない手でその線を書くのをやめる。
    /// 本譜の2手目が封じ手なら、画面の本譜は1手目で終わり、2手目の変化も出ない。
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

    /// **同じ手数で分岐し直したら、`fork_path` の要素は増えずに置き換わる。**
    ///
    /// 変化の1手目にさらに変化がぶら下がると、`fork_path` に同じ `te` が
    /// 2度来る。足してしまうと `te` が重複した経路になり、画面側の
    /// `cursorFromLite` が解けない形が索引に入る。
    ///
    /// **このマッチアームは組み立てを通るテストでは踏めない**（題材を作れない）ので、
    /// `fork_path` を組む関数を直に見る。
    #[test]
    fn a_second_fork_at_the_same_move_replaces_the_pointer() {
        let mut fps = vec![];
        push_or_replace_fork(&mut fps, 10, 0);
        push_or_replace_fork(&mut fps, 20, 1);
        assert_eq!(fps.len(), 2, "別の手数なら足す");

        push_or_replace_fork(&mut fps, 20, 2);
        assert_eq!(fps.len(), 2, "同じ手数で増えた");
        assert_eq!(fps[1].fork_index, 2, "置き換わっていない");

        // 並びは手数の昇順。`cursorFromLite` が前提にしている
        push_or_replace_fork(&mut fps, 15, 0);
        let te: Vec<u32> = fps.iter().map(|p| p.te).collect();
        assert_eq!(te, vec![10, 15, 20], "手数の昇順になっていない");
    }
}
