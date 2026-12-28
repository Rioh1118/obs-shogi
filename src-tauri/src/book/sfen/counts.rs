//! 盤と持ち駒の駒の数。1組の将棋の駒の数を隠蔽する。

pub(super) mod hand_count {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    /// 1種類の持ち駒の枚数。1から18までの値である。
    pub(in crate::book::sfen) struct HandCount(u32);

    impl HandCount {
        /// 持ち駒の駒の文字の前の数字を読み取る。空の文字列は1枚である。`1` も受け付ける。
        ///
        /// # エラー
        ///
        /// 1から18までの範囲にない場合と、先頭が `0` の場合に、理由の文を返す。
        pub(in crate::book::sfen) fn parse(digits: &str) -> Result<Self, String> {
            if digits.len() > 1 && digits.starts_with('0') {
                return Err(format!("持駒の枚数に先頭ゼロがある（{digits}）"));
            }

            let count = if digits.is_empty() {
                1
            } else {
                digits.parse::<u32>().unwrap_or(u32::MAX)
            };

            if count == 0 || count > 18 {
                return Err(format!("持駒の枚数が範囲外（{digits}）"));
            }

            Ok(Self(count))
        }

        pub(in crate::book::sfen) fn get(self) -> u32 {
            self.0
        }
    }
}

use hand_count::HandCount;

const PIECE_LIMITS: [(char, u32); 8] = [
    ('P', 18),
    ('L', 4),
    ('N', 4),
    ('S', 4),
    ('G', 4),
    ('B', 2),
    ('R', 2),
    ('K', 2),
];

#[derive(Default)]
/// 盤と持ち駒の、駒の種類ごとの枚数。
pub(super) struct PieceCounts {
    by_side: [[u32; PIECE_LIMITS.len()]; 2],
}

impl PieceCounts {
    /// 1枚を加算する。大文字は先手、小文字は後手の駒である。成駒は、成る前の駒の文字で指定する。
    ///
    /// # エラー
    ///
    /// 駒ではない文字の場合に、理由の文を返す。
    pub(super) fn add(&mut self, piece: char) -> Result<(), String> {
        let index = PIECE_LIMITS
            .iter()
            .position(|(kind, _)| *kind == piece.to_ascii_uppercase())
            .ok_or_else(|| format!("駒でない文字 {piece} がある"))?;

        let side = usize::from(piece.is_ascii_lowercase());
        self.by_side[side][index] += 1;
        Ok(())
    }

    pub(super) fn add_many(&mut self, piece: char, count: HandCount) -> Result<(), String> {
        for _ in 0..count.get() {
            self.add(piece)?;
        }
        Ok(())
    }

    /// 盤と持ち駒の合計を検査する。全部の駒を加算した後に呼び出す。
    ///
    /// # エラー
    ///
    /// 駒の数が1組の駒の数を超える場合と、同じ側に玉が2枚以上ある場合に、理由の文を返す。
    pub(super) fn validate(&self) -> Result<(), String> {
        for (index, (kind, limit)) in PIECE_LIMITS.iter().enumerate() {
            let total = self.by_side[0][index] + self.by_side[1][index];
            if total > *limit {
                return Err(format!("{kind} が{total}枚ある（多くても{limit}枚）"));
            }

            if *kind == 'K' && (self.by_side[0][index] > 1 || self.by_side[1][index] > 1) {
                return Err("同じ側に玉が2枚以上ある".to_string());
            }
        }

        Ok(())
    }
}
