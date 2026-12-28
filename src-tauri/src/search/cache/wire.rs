//! キャッシュの形式の、数値と文字列の表現。整数はリトルエンディアンで書き込む。
//! 値の意味と順序は `format` が定義する。

use crate::search::read::fs_scan::KifuKind;

pub(super) fn kind_to_u8(k: KifuKind) -> u8 {
    match k {
        KifuKind::Kif => 1,
        KifuKind::Ki2 => 2,
        KifuKind::Csa => 3,
        KifuKind::Jkf => 4,
    }
}
pub(super) fn u8_to_kind(v: u8) -> Result<KifuKind, String> {
    Ok(match v {
        1 => KifuKind::Kif,
        2 => KifuKind::Ki2,
        3 => KifuKind::Csa,
        4 => KifuKind::Jkf,
        _ => return Err(format!("bad kind: {v}")),
    })
}

pub(super) fn write_u8(w: &mut Vec<u8>, v: u8) {
    w.push(v);
}
pub(super) fn write_u16(w: &mut Vec<u8>, v: u16) {
    w.extend_from_slice(&v.to_le_bytes());
}
pub(super) fn write_u32(w: &mut Vec<u8>, v: u32) {
    w.extend_from_slice(&v.to_le_bytes());
}
pub(super) fn write_u64(w: &mut Vec<u8>, v: u64) {
    w.extend_from_slice(&v.to_le_bytes());
}

pub(super) fn write_string(w: &mut Vec<u8>, s: &str) {
    let b = s.as_bytes();
    write_u32(w, b.len() as u32);
    w.extend_from_slice(b);
}

/// キャッシュのバイト列を先頭から順に読み取る値。
///
/// 全部のメソッドは、残りのバイト数が不足している場合に、パニックしないで `Err` を返す。
pub(super) struct Reader<'a> {
    b: &'a [u8],
    i: usize,
}
impl<'a> Reader<'a> {
    pub(super) fn new(b: &'a [u8]) -> Self {
        Self { b, i: 0 }
    }
    pub(super) fn read_u8(&mut self) -> Result<u8, String> {
        if self.i + 1 > self.b.len() {
            return Err("unexpected eof".to_string());
        }
        let v = self.b[self.i];
        self.i += 1;
        Ok(v)
    }
    pub(super) fn read_u16(&mut self) -> Result<u16, String> {
        let a = self.read_fixed::<2>()?;
        Ok(u16::from_le_bytes(a))
    }
    pub(super) fn read_u32(&mut self) -> Result<u32, String> {
        let a = self.read_fixed::<4>()?;
        Ok(u32::from_le_bytes(a))
    }
    pub(super) fn read_u64(&mut self) -> Result<u64, String> {
        let a = self.read_fixed::<8>()?;
        Ok(u64::from_le_bytes(a))
    }
    pub(super) fn read_string(&mut self) -> Result<String, String> {
        let n = self.read_u32()? as usize;
        if self.i + n > self.b.len() {
            return Err("unexpected eof".to_string());
        }
        let s = std::str::from_utf8(&self.b[self.i..self.i + n]).map_err(|e| e.to_string())?;
        self.i += n;
        Ok(s.to_string())
    }
    /// 要素の数を読み取る。`min_bytes_each` は、1つの要素が使用する最小のバイト数である。
    ///
    /// 戻り値に `min_bytes_each` を掛けた値は、残りのバイト数以下である。
    /// キャッシュの内容は破損している可能性があるので、メモリを確保する大きさには、`read_u32` ではなく、この戻り値を使用する。
    ///
    /// # エラー
    ///
    /// 残りのバイト数で表現できない数の場合に返す。
    pub(super) fn read_len(&mut self, min_bytes_each: usize) -> Result<usize, String> {
        let n = self.read_u32()? as usize;
        let remaining = self.b.len() - self.i;
        if n.saturating_mul(min_bytes_each) > remaining {
            return Err(format!("bad length: {n} (remaining {remaining} bytes)"));
        }
        Ok(n)
    }

    pub(super) fn read_fixed<const N: usize>(&mut self) -> Result<[u8; N], String> {
        if self.i + N > self.b.len() {
            return Err("unexpected eof".to_string());
        }
        let mut out = [0u8; N];
        out.copy_from_slice(&self.b[self.i..self.i + N]);
        self.i += N;
        Ok(out)
    }
}
