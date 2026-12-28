const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(0|[1-9]\d*))?$/;

// tauri-cli が msi のバージョン（WiX の `major.minor.patch.build`）に許可する上限。出典は、tauri-cli 2.13.0 の
// `crates/tauri-bundler/src/bundle/windows/msi/mod.rs` の `validate_wix_version` と `convert_version` である。
const LIMITS = { major: 255, minor: 255, patch: 65535, preRelease: 65535 } as const;

/** リリースに使用できないタグの場合は理由の文を、使用できるタグの場合は `null` を返す */
export function releaseTagProblem(tag: string): string | null {
  const parts = TAG.exec(tag);
  if (!parts) {
    return `${tag} は vX.Y.Z か vX.Y.Z-N の形でない（N は10進数。msi は「-beta」などの語を受けない。「+」の付く版はこのリポジトリでは出さない）`;
  }
  const [, major, minor, patch, preRelease] = parts;
  const over = (
    [
      ["major", major],
      ["minor", minor],
      ["patch", patch],
      ["preRelease", preRelease],
    ] as const
  ).find(([name, value]) => value !== undefined && Number(value) > LIMITS[name]);
  if (over) {
    const [name, value] = over;
    return `${tag} の ${name}（${value}）が msi の上限 ${LIMITS[name]} を超える`;
  }
  return null;
}
