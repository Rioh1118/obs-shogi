//! OS がこのファイルをエンジンとして起動させるかを、起動する前に分かる範囲だけで判定する。
//!
//! 使い手は2つ。候補の一覧（`ai_library::engines`）は、どの理由も利用者に見せる。
//! 起動の失敗の分類（`start_failure::describe`）は、出力が終わった失敗のときに `Quarantined` かだけを見る。
//! 実行権限が無い、別の OS 向け、といった理由は、起動では `SpawnFailed` になり、OS のエラー文言のまま残る。

use serde::Serialize;
use std::fs;
use std::path::Path;

/// 起動できる見込み。候補から外す理由ではなく、利用者に見せる理由
///
/// 外してしまうと「置いたのに出てこない」になり、直し方（実行権限を付ける、
/// macOS で開くのを許可する、読み取り権限を付ける）に辿り着けない。
///
/// **理由は1つだけ返す。** 見る順は `inspect`（読めるか → この OS 向けか）、
/// 続いて `launchability`（実行権限 → 隔離属性）で、直す順と同じにしてある
/// （実行権限が無いと、macOS の許可を与えても起動できない）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Launchability {
    /// 起動の前に分かる範囲では、止めるものが無い
    Ready,
    /// 実行ファイルの形をしているが、実行権限が無い。
    /// Unix の権限を記録しない zip（Windows で作ったものなど）を展開すると 0644 になる
    NotExecutable,
    /// macOS の隔離属性が付いたまま、利用者がまだ開くのを許可していない。
    /// **許可済みなら属性が残っていても動く**ので、属性の有無ではなく許可のフラグで見る
    Quarantined,
    /// 読めないので、実行ファイルかどうかも判らない（読み取り権限が無い、など）
    Unreadable,
    /// 別の OS 向けの実行ファイル（macOS に置いた Linux 版・Windows 版、Linux に置いた
    /// macOS 版・Windows 版）と、この機械の CPU で動かない実行ファイル（Rosetta 2 の無い
    /// Apple シリコンの Mac に置いた Intel 版など）。Windows では `.exe` 以外を中身で見ないので出ない
    WrongPlatform,
}

/// 1つのファイルが実行ファイルか、実行ファイルならどこまで起動できる見込みか
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Inspection {
    /// 実行ファイルではない（評価関数、説明書、共有ライブラリ）。候補に出さない
    NotAProgram,
    /// 実行ファイル。起動を止めるものがあれば、その理由を持つ
    Program(Launchability),
}

/// 1つのファイルが実行ファイルかと、起動できる見込みを返す。symlink はリンク先を見る
/// （起動するのはリンク先なので）。
///
/// Unix では実行権限・先頭のバイト・隔離属性の3つを、**全部同じ実体から読む。**
/// 1つでもリンク自身から読むと、リンク先が起動できないのに `Ready` を返す。
/// パスを辿れない（無い、リンク先が無い）ときは `Unreadable` を返す。
pub fn inspect(path: &Path) -> Inspection {
    #[cfg(not(windows))]
    return inspect_on(path, &Host::this_machine());
    #[cfg(windows)]
    return inspect_with(path, program_kind);
}

/// `inspect` を、ファイルを起動する機械の CPU を与えて行う。
/// テストは、テストを流す機械の CPU に依らずに CPU の組み合わせを見るのにこれを呼ぶ
#[cfg(not(windows))]
fn inspect_on(path: &Path, host: &Host) -> Inspection {
    inspect_with(path, |resolved| program_kind(resolved, host))
}

fn inspect_with(path: &Path, program_kind: impl Fn(&Path) -> Kind) -> Inspection {
    let Ok(resolved) = fs::canonicalize(path) else {
        return Inspection::Program(Launchability::Unreadable);
    };
    let file_name = resolved
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if is_shared_library(&file_name) {
        return Inspection::NotAProgram;
    }

    match program_kind(&resolved) {
        Kind::NotAProgram => Inspection::NotAProgram,
        Kind::Unreadable => Inspection::Program(Launchability::Unreadable),
        Kind::OtherPlatform => Inspection::Program(Launchability::WrongPlatform),
        Kind::Native => Inspection::Program(launchability(&resolved)),
    }
}

/// 先頭のバイト（Windows では拡張子）から分かる、ファイルの種類。
/// `OtherPlatform` は別の OS 向けと、この機械の CPU で動かないものの両方
enum Kind {
    Native,
    // Windows は拡張子だけで見るので作らない。分けると、判定の結果を受ける側が OS ごとに分かれる
    #[cfg_attr(windows, allow(dead_code))]
    OtherPlatform,
    NotAProgram,
    Unreadable,
}

/// 共有ライブラリは実行ビットを持ち、先頭も実行ファイルと同じ形（Mach-O / ELF）をしている。
/// 同梱のライブラリ（`libomp.dylib` など）を候補に出さないため、**ファイル名の拡張子**で除く。
/// Windows の `.dll` は `program_kind` が `.exe` 以外を通さないので、ここでは見ない
fn is_shared_library(file_name: &str) -> bool {
    let lower = file_name.to_ascii_lowercase();
    lower.ends_with(".dylib") || lower.ends_with(".so") || lower.contains(".so.")
}

/// 実行形式の種類と CPU を読むのに要る先頭の長さ。universal の Mach-O は CPU ごとに20バイトの表を持つ
#[cfg(not(windows))]
const HEAD_LEN: u64 = 512;

/// Unix では**先頭のバイト**で見る。実行ビットは配布物の作り方次第で評価関数にも付く
/// （全ファイルを 0755 で保存した zip を展開した場合）ので、それでは判定できない
#[cfg(not(windows))]
fn program_kind(path: &Path, host: &Host) -> Kind {
    use std::io::Read;

    let mut head = Vec::new();
    let read = fs::File::open(path).and_then(|file| file.take(HEAD_LEN).read_to_end(&mut head));
    match read {
        // 4バイトに満たない。実行ファイルではありえない
        Ok(_) if head.len() < 4 => Kind::NotAProgram,
        Ok(_) => header_kind(&head, host),
        Err(_) => Kind::Unreadable,
    }
}

/// Windows は起動の仕方を拡張子で決める（`CreateProcess`）。先頭の `MZ` は `.dll` も
/// 同じ形なので、中身を見ても拡張子に頼ることになる。
/// CPU は見ない。配布物は x64 だけで、ARM の Windows ではそれがエミュレーションで動き、
/// ARM64 の `.exe` も動く。x64 の機械に ARM64 の `.exe` を置いた場合だけ見逃す
#[cfg(windows)]
fn program_kind(path: &Path) -> Kind {
    let is_exe = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    if is_exe {
        Kind::Native
    } else {
        Kind::NotAProgram
    }
}

/// 実行形式の先頭。Mach-O（32/64 ビット、両エンディアン、universal）と ELF は
/// どちらが動くかが OS で決まる（`native_format`）。`#!` で始まるスクリプトはどちらでも動く。
/// `MZ` は Windows の実行形式。
///
/// この OS の形式でも、ヘッダに書かれた CPU がこの機械で動かなければ `OtherPlatform`。
/// macOS 向けのやねうら王は Apple シリコン向けと Intel 向けを同じ配布物に入れているので、
/// 先頭の4バイトだけでは取り違えを見分けられない
#[cfg(not(windows))]
fn header_kind(head: &[u8], host: &Host) -> Kind {
    const MACH_O: [[u8; 4]; 5] = [
        [0xfe, 0xed, 0xfa, 0xce],
        [0xfe, 0xed, 0xfa, 0xcf],
        [0xce, 0xfa, 0xed, 0xfe],
        [0xcf, 0xfa, 0xed, 0xfe],
        [0xca, 0xfe, 0xba, 0xbe],
    ];
    const ELF: [u8; 4] = [0x7f, b'E', b'L', b'F'];

    let magic = [head[0], head[1], head[2], head[3]];
    let format = if MACH_O.contains(&magic) {
        Format::MachO
    } else if magic == ELF {
        Format::Elf
    } else if magic.starts_with(b"#!") {
        return Kind::Native;
    } else if magic.starts_with(b"MZ") {
        return Kind::OtherPlatform;
    } else {
        return Kind::NotAProgram;
    };
    if Some(format) != native_format() {
        return Kind::OtherPlatform;
    }
    let cpus = match format {
        Format::MachO => mach_o_cpus(head),
        Format::Elf => vec![elf_cpu(head)],
    };
    if host.runs_any(&cpus) {
        Kind::Native
    } else {
        Kind::OtherPlatform
    }
}

/// Unix の実行形式。どちらを起動できるかは OS で決まる（`native_format`）
#[cfg(not(windows))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum Format {
    MachO,
    Elf,
}

/// この OS が起動する形式。macOS は Mach-O、それ以外の Unix は ELF
#[cfg(not(windows))]
fn native_format() -> Option<Format> {
    if cfg!(target_os = "macos") {
        Some(Format::MachO)
    } else if cfg!(unix) {
        Some(Format::Elf)
    } else {
        None
    }
}

/// 実行形式のヘッダに書かれる CPU のうち、動くかを判定するもの。エンジンの配布物が分けているのはこの2つ
#[cfg(not(windows))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Cpu {
    X86_64,
    Arm64,
}

/// ファイルを起動する機械
#[cfg(not(windows))]
#[derive(Debug, Clone, Copy)]
struct Host {
    /// 機械の CPU。2つのどちらでもなければ `None`（CPU では断らない）
    cpu: Option<Cpu>,
    /// x86_64 の実行形式を訳して動かせるか（Apple シリコンの Mac に Rosetta 2 が入っている）
    translates_x86_64: bool,
}

#[cfg(not(windows))]
impl Host {
    /// Intel 版のアプリは、Apple シリコンの Mac でも Rosetta 2 を通して動く。そのときアプリから見える
    /// CPU は x86_64 なので、Intel 版のアプリでは CPU で断らない（そのまま動く arm64 のエンジンを断らないため）
    #[cfg(target_os = "macos")]
    fn this_machine() -> Self {
        if cfg!(target_arch = "aarch64") {
            Host {
                cpu: Some(Cpu::Arm64),
                translates_x86_64: rosetta_is_installed(),
            }
        } else {
            Host {
                cpu: None,
                translates_x86_64: false,
            }
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    fn this_machine() -> Self {
        let cpu = if cfg!(target_arch = "x86_64") {
            Some(Cpu::X86_64)
        } else if cfg!(target_arch = "aarch64") {
            Some(Cpu::Arm64)
        } else {
            None
        };
        Host {
            cpu,
            translates_x86_64: false,
        }
    }

    /// 実行形式の中の1つでも動くか。**読めない・知らない CPU が1つでもあれば動くとみなす。**
    /// 断るのは、動かないと言い切れるときだけ（動くものを選べなくするより、起動の失敗の帯の方が直せる）
    fn runs_any(&self, cpus: &[Option<Cpu>]) -> bool {
        let Some(host) = self.cpu else {
            return true;
        };
        cpus.is_empty()
            || cpus.iter().any(|cpu| match cpu {
                None => true,
                Some(cpu) if *cpu == host => true,
                Some(Cpu::X86_64) => self.translates_x86_64,
                Some(Cpu::Arm64) => false,
            })
    }
}

/// Rosetta 2 が入っているか。入れると置かれるファイルの有無で見る。
/// 場所が macOS の版で変わると、動く Intel 版のエンジンを断ってしまうので、知られた2か所のどちらかで足りる
#[cfg(target_os = "macos")]
fn rosetta_is_installed() -> bool {
    [
        "/Library/Apple/usr/libexec/oah/libRosettaRuntime",
        "/Library/Apple/usr/share/rosetta/rosetta",
    ]
    .iter()
    .any(|marker| Path::new(marker).exists())
}

#[cfg(not(windows))]
fn cpu_of_mach_o(cputype: u32) -> Option<Cpu> {
    const CPU_TYPE_X86_64: u32 = 0x0100_0007;
    const CPU_TYPE_ARM64: u32 = 0x0100_000c;
    match cputype {
        CPU_TYPE_X86_64 => Some(Cpu::X86_64),
        CPU_TYPE_ARM64 => Some(Cpu::Arm64),
        _ => None,
    }
}

#[cfg(not(windows))]
fn u32_at(head: &[u8], at: usize, big_endian: bool) -> Option<u32> {
    let bytes: [u8; 4] = head.get(at..at + 4)?.try_into().ok()?;
    Some(if big_endian {
        u32::from_be_bytes(bytes)
    } else {
        u32::from_le_bytes(bytes)
    })
}

/// Mach-O のヘッダに書かれた CPU。universal なら入っている CPU を全部（mach-o/fat.h の表。表は常にビッグエンディアン）。
/// 読めない所は `None` で返す
#[cfg(not(windows))]
fn mach_o_cpus(head: &[u8]) -> Vec<Option<Cpu>> {
    /// これより多い CPU を持つ universal は無い。Java のクラスファイルも同じ先頭を持つので、それを外す目安
    const MAX_FAT_ARCHS: u32 = 16;
    const FAT_ARCH_LEN: usize = 20;
    match head[..4] {
        [0xca, 0xfe, 0xba, 0xbe] => {
            let count = u32_at(head, 4, true).unwrap_or(0);
            if count == 0 || count > MAX_FAT_ARCHS {
                return vec![None];
            }
            (0..count as usize)
                .map(|i| u32_at(head, 8 + i * FAT_ARCH_LEN, true).and_then(cpu_of_mach_o))
                .collect()
        }
        [0xfe, 0xed, 0xfa, _] => vec![u32_at(head, 4, true).and_then(cpu_of_mach_o)],
        _ => vec![u32_at(head, 4, false).and_then(cpu_of_mach_o)],
    }
}

/// ELF のヘッダに書かれた CPU（e_machine の欄。エンディアンはヘッダの6バイト目に従う）
#[cfg(not(windows))]
fn elf_cpu(head: &[u8]) -> Option<Cpu> {
    const EM_X86_64: u16 = 62;
    const EM_AARCH64: u16 = 183;
    let bytes: [u8; 2] = head.get(18..20)?.try_into().ok()?;
    let machine = match head.get(5) {
        Some(2) => u16::from_be_bytes(bytes),
        _ => u16::from_le_bytes(bytes),
    };
    match machine {
        EM_X86_64 => Some(Cpu::X86_64),
        EM_AARCH64 => Some(Cpu::Arm64),
        _ => None,
    }
}

#[cfg(unix)]
fn launchability(path: &Path) -> Launchability {
    use std::os::unix::fs::PermissionsExt;
    let Ok(meta) = fs::metadata(path) else {
        return Launchability::Unreadable;
    };
    if meta.permissions().mode() & 0o111 == 0 {
        return Launchability::NotExecutable;
    }
    if quarantine_blocks(path) {
        return Launchability::Quarantined;
    }
    Launchability::Ready
}

#[cfg(not(unix))]
fn launchability(_path: &Path) -> Launchability {
    Launchability::Ready
}

/// `com.apple.quarantine` が付いていて、利用者がまだ開くのを許可していないか。
/// 呼び出し側は `canonicalize` 済みのパスを渡す（`xattr::get` はリンクを辿らない）
#[cfg(target_os = "macos")]
fn quarantine_blocks(path: &Path) -> bool {
    let Ok(Some(value)) = xattr::get(path, "com.apple.quarantine") else {
        return false;
    };
    !quarantine_is_approved(&String::from_utf8_lossy(&value))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn quarantine_blocks(_path: &Path) -> bool {
    false
}

/// 隔離属性の値は `<flags(16進)>;<時刻>;<アプリ>;<UUID>`。
/// flags の 0x0040 が立っていれば、利用者が開くのを許可している（手元の許可済みエンジンは
/// `00c1`、ダウンロード直後は `0081`）。**読めない値は許可されていないものとして扱う**
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn quarantine_is_approved(value: &str) -> bool {
    const USER_APPROVED: u16 = 0x0040;
    value
        .split(';')
        .next()
        .and_then(|flags| u16::from_str_radix(flags, 16).ok())
        .is_some_and(|flags| flags & USER_APPROVED != 0)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use test_support::dir::temp_dir;

    const MACH_O_64: [u8; 4] = [0xcf, 0xfa, 0xed, 0xfe];
    const ELF: [u8; 4] = [0x7f, b'E', b'L', b'F'];
    /// この OS で動く形式と、動かない形式の先頭
    const NATIVE: [u8; 4] = if cfg!(target_os = "macos") {
        MACH_O_64
    } else {
        ELF
    };
    const FOREIGN: [u8; 4] = if cfg!(target_os = "macos") {
        ELF
    } else {
        MACH_O_64
    };

    fn write(path: &Path, head: &[u8], mode: u32) {
        let mut bytes = head.to_vec();
        bytes.extend_from_slice(b"rest of the file");
        fs::write(path, bytes).expect("書けない");
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).expect("権限を変えられない");
    }

    fn program(launch: Launchability) -> Inspection {
        Inspection::Program(launch)
    }

    #[test]
    fn native_formats_are_programs_and_others_are_not() {
        let dir = temp_dir("launchable-formats");
        write(&dir.join("native"), &NATIVE, 0o755);
        write(&dir.join("run.sh"), b"#!/bin/sh\n", 0o755);
        write(&dir.join("nn.bin"), b"\x00\x01\x02\x03", 0o755);
        fs::write(dir.join("tiny"), b"#").expect("書けない");

        assert_eq!(inspect(&dir.join("native")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("run.sh")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("nn.bin")), Inspection::NotAProgram);
        // 4バイトに満たないものは読めないのではなく、実行ファイルではない
        assert_eq!(inspect(&dir.join("tiny")), Inspection::NotAProgram);
        let _ = fs::remove_dir_all(&dir);
    }

    /// 別の OS 向けの版は、黙って外さず別の OS 向けと言う（Windows 版、Mac と Linux の取り違え）
    #[test]
    fn executables_for_another_os_are_reported_as_the_wrong_platform() {
        let dir = temp_dir("launchable-foreign");
        write(&dir.join("YaneuraOu_AVX2.exe"), b"MZ\x90\x00", 0o644);
        write(&dir.join("foreign"), &FOREIGN, 0o755);

        assert_eq!(
            inspect(&dir.join("YaneuraOu_AVX2.exe")),
            program(Launchability::WrongPlatform)
        );
        assert_eq!(
            inspect(&dir.join("foreign")),
            program(Launchability::WrongPlatform)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    /// 共有ライブラリはファイル名の拡張子で除く。フォルダ名は見ない
    #[test]
    fn shared_libraries_are_not_programs() {
        let dir = temp_dir("launchable-libs");
        fs::create_dir_all(dir.join("v1.so.2")).expect("作れない");
        write(&dir.join("libomp.dylib"), &MACH_O_64, 0o755);
        write(&dir.join("libfoo.so.1"), &ELF, 0o755);
        write(&dir.join("libbar.so"), &ELF, 0o755);
        write(&dir.join("LIBBAZ.DYLIB"), &MACH_O_64, 0o755);
        write(&dir.join("v1.so.2/engine"), &NATIVE, 0o755);

        assert_eq!(inspect(&dir.join("libomp.dylib")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("libfoo.so.1")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("libbar.so")), Inspection::NotAProgram);
        // 拡張子は大文字小文字を区別しない
        assert_eq!(inspect(&dir.join("LIBBAZ.DYLIB")), Inspection::NotAProgram);
        assert_eq!(
            inspect(&dir.join("v1.so.2/engine")),
            program(Launchability::Ready)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    /// Mach-O の先頭は5つの形（32/64 ビット、両エンディアン、universal）のどれでも同じに扱う。
    /// 配布物の macOS 版は universal が多く、1つでも漏れると候補から黙って消える
    #[test]
    fn every_mach_o_header_is_judged_alike() {
        let expected = if cfg!(target_os = "macos") {
            program(Launchability::Ready)
        } else {
            program(Launchability::WrongPlatform)
        };
        let dir = temp_dir("launchable-mach-o");
        for (i, head) in [
            [0xfe, 0xed, 0xfa, 0xce],
            [0xfe, 0xed, 0xfa, 0xcf],
            [0xce, 0xfa, 0xed, 0xfe],
            [0xcf, 0xfa, 0xed, 0xfe],
            [0xca, 0xfe, 0xba, 0xbe],
        ]
        .iter()
        .enumerate()
        {
            let path = dir.join(format!("engine{i}"));
            write(&path, head, 0o755);
            assert_eq!(inspect(&path), expected, "{head:02x?}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    /// この OS の形式で、ヘッダに書かれた CPU が `cpu` の実行形式の先頭（Mach-O は 64 ビットのリトルエンディアン）
    fn native_for(cpu: Cpu) -> Vec<u8> {
        if cfg!(target_os = "macos") {
            let cputype: u32 = match cpu {
                Cpu::X86_64 => 0x0100_0007,
                Cpu::Arm64 => 0x0100_000c,
            };
            let mut head = MACH_O_64.to_vec();
            head.extend_from_slice(&cputype.to_le_bytes());
            head
        } else {
            let machine: u16 = match cpu {
                Cpu::X86_64 => 62,
                Cpu::Arm64 => 183,
            };
            let mut head = vec![0x7f, b'E', b'L', b'F', 2, 1, 1, 0];
            head.resize(18, 0);
            head.extend_from_slice(&machine.to_le_bytes());
            head
        }
    }

    const INTEL: Host = Host {
        cpu: Some(Cpu::X86_64),
        translates_x86_64: false,
    };
    const APPLE_SILICON_WITHOUT_ROSETTA: Host = Host {
        cpu: Some(Cpu::Arm64),
        translates_x86_64: false,
    };
    const APPLE_SILICON_WITH_ROSETTA: Host = Host {
        cpu: Some(Cpu::Arm64),
        translates_x86_64: true,
    };

    /// この OS の形式でも、機械の CPU で動かないものは別の OS 向けと同じに扱う。
    /// やねうら王の macOS 版は Apple シリコン向けと Intel 向けを同じ配布物に入れている
    #[test]
    fn an_executable_for_another_cpu_is_reported_as_the_wrong_platform() {
        let dir = temp_dir("launchable-cpu");
        write(&dir.join("for_intel"), &native_for(Cpu::X86_64), 0o755);
        write(&dir.join("for_arm"), &native_for(Cpu::Arm64), 0o755);
        let judged = |name: &str, host: &Host| inspect_on(&dir.join(name), host);

        assert_eq!(judged("for_intel", &INTEL), program(Launchability::Ready));
        assert_eq!(
            judged("for_arm", &INTEL),
            program(Launchability::WrongPlatform)
        );
        assert_eq!(
            judged("for_arm", &APPLE_SILICON_WITHOUT_ROSETTA),
            program(Launchability::Ready)
        );
        assert_eq!(
            judged("for_intel", &APPLE_SILICON_WITHOUT_ROSETTA),
            program(Launchability::WrongPlatform)
        );
        // Rosetta 2 があれば Intel 向けも動く
        assert_eq!(
            judged("for_intel", &APPLE_SILICON_WITH_ROSETTA),
            program(Launchability::Ready)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    /// universal の Mach-O は、入っている CPU のどれか1つが動けば動く
    #[test]
    fn a_universal_mach_o_runs_if_any_slice_runs() {
        fn fat(cputypes: &[u32]) -> Vec<u8> {
            let mut head = vec![0xca, 0xfe, 0xba, 0xbe];
            head.extend_from_slice(&(cputypes.len() as u32).to_be_bytes());
            for cputype in cputypes {
                head.extend_from_slice(&cputype.to_be_bytes());
                head.extend_from_slice(&[0; 16]);
            }
            head
        }
        let both = mach_o_cpus(&fat(&[0x0100_0007, 0x0100_000c]));
        assert_eq!(both, vec![Some(Cpu::X86_64), Some(Cpu::Arm64)]);
        assert!(INTEL.runs_any(&both));
        assert!(APPLE_SILICON_WITHOUT_ROSETTA.runs_any(&both));

        let intel_only = mach_o_cpus(&fat(&[0x0100_0007]));
        assert!(!APPLE_SILICON_WITHOUT_ROSETTA.runs_any(&intel_only));
    }

    /// 読めない・知らない CPU では断らない。動くものを選べなくするより、起動の失敗の帯の方が直せる
    #[test]
    fn an_unknown_cpu_is_not_refused() {
        // 先頭の4バイトだけで CPU の欄が無い、知らない CPU（PowerPC）、表が大きすぎる universal（Java のクラスファイル）
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xcf, 0xfa, 0xed, 0xfe])));
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xcf, 0xfa, 0xed, 0xfe, 0x12, 0, 0, 0])));
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 0x41])));
        assert!(INTEL.runs_any(&[elf_cpu(&[0x7f, b'E', b'L', b'F'])]));
        let unknown_machine = Host {
            cpu: None,
            translates_x86_64: false,
        };
        assert!(unknown_machine.runs_any(&[Some(Cpu::Arm64)]));
    }

    /// ELF の CPU の欄はファイルのエンディアンで読む
    #[test]
    fn elf_machines_are_read_in_the_file_byte_order() {
        let mut little = vec![0x7f, b'E', b'L', b'F', 2, 1];
        little.resize(18, 0);
        little.extend_from_slice(&183u16.to_le_bytes());
        assert_eq!(elf_cpu(&little), Some(Cpu::Arm64));

        let mut big = vec![0x7f, b'E', b'L', b'F', 2, 2];
        big.resize(18, 0);
        big.extend_from_slice(&62u16.to_be_bytes());
        assert_eq!(elf_cpu(&big), Some(Cpu::X86_64));
    }

    /// 辿れないパス（無い、リンク先が無い）は、実行ファイルでないと言わず読めないと言う
    #[test]
    fn a_path_that_cannot_be_followed_is_unreadable() {
        let dir = temp_dir("launchable-dangling");
        symlink(dir.join("gone"), dir.join("link")).expect("リンクを作れない");

        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::Unreadable)
        );
        assert_eq!(
            inspect(&dir.join("missing")),
            program(Launchability::Unreadable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_program_without_the_execute_bit_is_not_executable() {
        let dir = temp_dir("launchable-noexec");
        write(&dir.join("engine"), &NATIVE, 0o644);

        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::NotExecutable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    /// 読めないものは黙って外さない。root で走ると権限が効かないので飛ばす
    #[test]
    fn an_unreadable_file_is_reported_as_unreadable() {
        let dir = temp_dir("launchable-unreadable");
        write(&dir.join("engine"), &NATIVE, 0o000);
        if fs::File::open(dir.join("engine")).is_ok() {
            let _ = fs::remove_dir_all(&dir);
            return;
        }

        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::Unreadable)
        );
        let _ = fs::set_permissions(dir.join("engine"), fs::Permissions::from_mode(0o644));
        let _ = fs::remove_dir_all(&dir);
    }

    /// symlink はリンク先の権限を見る
    #[test]
    fn a_symlink_is_judged_by_its_target() {
        let dir = temp_dir("launchable-link");
        write(&dir.join("real"), &NATIVE, 0o644);
        symlink(dir.join("real"), dir.join("link")).expect("リンクを作れない");

        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::NotExecutable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_quarantine_flag_decides_approval() {
        // 手元の許可済みエンジンに付いていた値
        assert!(quarantine_is_approved(
            "00c1;6720a1b0;Chrome;D7E1A0F3-0000-0000-0000-000000000000"
        ));
        // ダウンロード直後（まだ開いていない）
        assert!(!quarantine_is_approved("0081;6720a1b0;Chrome;"));
        assert!(!quarantine_is_approved("0083;6720a1b0;Safari;"));
        // 読めない値は許可されていないものとして扱う
        assert!(!quarantine_is_approved(""));
        assert!(!quarantine_is_approved("zz;1;x;"));
    }

    /// 属性の有無ではなく許可のフラグで見る。リンク越しでもリンク先の属性で判定する
    #[cfg(target_os = "macos")]
    #[test]
    fn an_unapproved_quarantine_is_reported_even_through_a_symlink() {
        fn set_quarantine(path: &Path, value: &str) {
            xattr::set(path, "com.apple.quarantine", value.as_bytes()).expect("属性を付けられない");
        }

        let dir = temp_dir("launchable-quarantine");
        write(&dir.join("engine"), &MACH_O_64, 0o755);
        symlink(dir.join("engine"), dir.join("link")).expect("リンクを作れない");

        set_quarantine(&dir.join("engine"), "0081;6720a1b0;Chrome;");
        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::Quarantined)
        );
        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::Quarantined)
        );

        set_quarantine(&dir.join("engine"), "00c1;6720a1b0;Chrome;");
        assert_eq!(inspect(&dir.join("engine")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("link")), program(Launchability::Ready));
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(all(test, windows))]
mod on_windows {
    use super::*;
    use test_support::dir::temp_dir;

    /// Windows は起動の仕方を拡張子で決めるので、中身が `MZ` でも `.exe` 以外は実行ファイルではない
    #[test]
    fn only_exe_files_are_programs_on_windows() {
        let dir = temp_dir("launchable-windows");
        for name in [
            "YaneuraOu.exe",
            "ENGINE.EXE",
            "engine.dll",
            "nn.bin",
            "engine",
        ] {
            fs::write(dir.join(name), b"MZ\x90\x00rest of the file").expect("書けない");
        }

        assert_eq!(
            inspect(&dir.join("YaneuraOu.exe")),
            Inspection::Program(Launchability::Ready)
        );
        assert_eq!(
            inspect(&dir.join("ENGINE.EXE")),
            Inspection::Program(Launchability::Ready)
        );
        assert_eq!(inspect(&dir.join("engine.dll")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("nn.bin")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("engine")), Inspection::NotAProgram);
        assert_eq!(
            inspect(&dir.join("missing.exe")),
            Inspection::Program(Launchability::Unreadable)
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
