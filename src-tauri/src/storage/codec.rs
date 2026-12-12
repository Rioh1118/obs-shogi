//! 値1つとバイト列の相互変換。
//!
//! 置き場を知らない。どこへ置くかは [`BlobStore`](super::BlobStore) が決め、
//! ここは値をどう並べるかだけを決める。
//!
//! 圧縮は符号化と直交するので、[`Zstd`] が中の [`Codec`] を包む形で入れ子にする。
//! 索引の並べ方を変えても圧縮は動かないし、逆も同じ。

use super::{BlobStore, StoreError};

/// 値1つとバイト列の相互変換
///
/// 入口と出口の型は違ってよい。詰めるのは生きている状態への借用で足りるが、
/// 取り出すのは所有した値でないと使えない。1つの型にすると、詰めるたびに状態を丸ごと複製する。
///
/// `decode(encode(v))` は `v` と同じ意味の値を返す。同じにならない形（丸めや切り捨て）を
/// 入れるなら、それが意図であることを実装側の doc に書くこと。
pub trait Codec {
    /// 詰めるもの。借用でよい
    type Input<'a>;
    /// 取り出すもの。所有した値
    type Output;

    fn encode(&self, value: Self::Input<'_>) -> Result<Vec<u8>, String>;
    /// **バイト列を受け取る。** 包む側（[`Zstd`]）が、展開し終えた元のバイト列を
    /// 中の復号の前に捨てられるように。
    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String>;
}

/// 中の [`Codec`] の結果を zstd で包む。
///
/// **level=1 は速さを取る。** 起動のたびに展開するので、縮みより展開の速さが効く。
///
/// 包むときは展開後の大きさをフレームに書き、展開するときはその大きさで1度だけ確保する。
/// 大きさの無いフレームと、圧縮の `MAX_RATIO` 倍を超える大きさを書いたフレームは、
/// 伸ばしながら展開する。
pub struct Zstd<C>(pub C);

/// 展開後の大きさとして信じる、圧縮後の大きさに対する倍率の上限。
/// 化けたフレームが書いている大きさを、そのまま確保しないため。
pub const MAX_RATIO: usize = 16;

impl<C: Codec> Codec for Zstd<C> {
    type Input<'a> = C::Input<'a>;
    type Output = C::Output;

    fn encode(&self, value: Self::Input<'_>) -> Result<Vec<u8>, String> {
        let body = self.0.encode(value)?;
        zstd::bulk::compress(&body, 1).map_err(|e| format!("zstd encode: {e}"))
    }

    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String> {
        let body = unzstd(&bytes).map_err(|e| format!("zstd decode: {e}"))?;
        drop(bytes);
        self.0.decode(body)
    }
}

fn unzstd(bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    let limit = bytes.len().saturating_mul(MAX_RATIO);
    match zstd::zstd_safe::get_frame_content_size(bytes) {
        Ok(Some(size)) if size as usize <= limit => zstd::bulk::decompress(bytes, size as usize),
        _ => zstd::stream::decode_all(bytes),
    }
}

/// 値を符号化して置く。
pub fn save<C: Codec>(
    store: &dyn BlobStore,
    codec: &C,
    key: &str,
    value: C::Input<'_>,
) -> Result<(), String> {
    let bytes = codec.encode(value)?;
    store.save(key, &bytes).map_err(|e| format!("save: {e}"))
}

/// 置いてあるものを読んで復号する。
///
/// **置かれていないことと、読めないことを区別しない。** どちらも呼び出し側にとっては
/// 「復元できない」で、次の手（作り直す）が同じだから。
pub fn load<C: Codec>(store: &dyn BlobStore, codec: &C, key: &str) -> Result<C::Output, String> {
    let bytes = match store.load(key) {
        Ok(v) => v,
        Err(StoreError::NotFound) => return Err("not found".to_owned()),
        Err(e) => return Err(format!("load: {e}")),
    };
    codec.decode(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::InMemory;

    /// 数を4バイトで並べるだけの codec。入れ子の形を試すための題材
    struct U32Codec;

    impl Codec for U32Codec {
        type Input<'a> = &'a u32;
        type Output = u32;

        fn encode(&self, value: &u32) -> Result<Vec<u8>, String> {
            Ok(value.to_le_bytes().to_vec())
        }

        fn decode(&self, bytes: Vec<u8>) -> Result<u32, String> {
            let b: [u8; 4] = bytes
                .as_slice()
                .try_into()
                .map_err(|_| "4バイトでない".to_owned())?;
            Ok(u32::from_le_bytes(b))
        }
    }

    /// 置いて読み戻すと同じ値が返る。
    #[test]
    fn a_value_survives_a_round_trip() {
        let store = InMemory::new();
        save(&store, &U32Codec, "k", &42).expect("置けない");
        assert_eq!(load(&store, &U32Codec, "k").expect("読めない"), 42);
    }

    /// 圧縮を挟んでも同じ値が返る。
    #[test]
    fn wrapping_in_zstd_does_not_change_the_value() {
        let store = InMemory::new();
        let codec = Zstd(U32Codec);
        save(&store, &codec, "k", &42).expect("置けない");
        assert_eq!(load(&store, &codec, "k").expect("読めない"), 42);
    }

    /// 圧縮した blob は、中の codec だけでは読めない。包み方を変えたのに読む側を直し忘れる形を落とす。
    #[test]
    fn a_compressed_blob_is_not_readable_by_the_inner_codec() {
        let store = InMemory::new();
        save(&store, &Zstd(U32Codec), "k", &42).expect("置けない");
        assert!(load(&store, &U32Codec, "k").is_err());
    }

    /// 置いていないものを読むと失敗する。復元では、初回の起動がこの経路を通る。
    #[test]
    fn loading_something_never_saved_fails() {
        let store = InMemory::new();
        assert!(load(&store, &U32Codec, "k").is_err());
    }

    /// 置き場が置けないと、値を置くのも失敗する。
    #[test]
    fn a_failing_store_makes_the_save_fail() {
        assert!(save(&InMemory::failing(), &U32Codec, "k", &42).is_err());
    }

    /// 包むときは展開後の大きさをフレームに書く。書かないと、展開のたびに
    /// 出力を倍々に伸ばし、展開後の大きさの最大2倍を確保し直す。
    #[test]
    fn a_wrapped_value_records_its_size() {
        // 1ブロック（128KiB）に収まると、流しながら包んでも大きさが書かれる
        let body: Vec<u8> = (0..1u32 << 20)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
            .collect();
        let wrapped = Zstd(Bytes).encode(&body[..]).expect("包めない");
        assert_eq!(
            zstd::zstd_safe::get_frame_content_size(&wrapped).expect("フレームでない"),
            Some(body.len() as u64),
        );
    }

    /// 大きさの無いフレームも展開できる。
    #[test]
    fn a_frame_without_its_size_is_still_read() {
        let mut enc = zstd::stream::Encoder::new(Vec::new(), 1).expect("包めない");
        enc.include_contentsize(false).expect("設定できない");
        std::io::Write::write_all(&mut enc, &[7u8; 1000]).expect("書けない");
        let old = enc.finish().expect("包めない");
        assert_eq!(
            zstd::zstd_safe::get_frame_content_size(&old).expect("フレームでない"),
            None,
            "題材が大きさを書いている"
        );
        assert_eq!(Zstd(Bytes).decode(old).expect("読めない"), vec![7u8; 1000]);
    }

    /// 圧縮の上限倍率を超える大きさを書いたフレームも、伸ばしながら展開できる。
    #[test]
    fn a_frame_beyond_the_ratio_is_still_read() {
        let n = 4096 * MAX_RATIO;
        let dense = Zstd(Bytes).encode(&vec![0u8; n][..]).expect("包めない");
        assert!(
            dense.len() * MAX_RATIO < n,
            "題材が上限倍率の内に収まっている"
        );
        assert_eq!(Zstd(Bytes).decode(dense).expect("読めない"), vec![0u8; n]);
    }

    struct Bytes;

    impl Codec for Bytes {
        type Input<'a> = &'a [u8];
        type Output = Vec<u8>;

        fn encode(&self, value: &[u8]) -> Result<Vec<u8>, String> {
            Ok(value.to_vec())
        }

        fn decode(&self, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
            Ok(bytes)
        }
    }
}
