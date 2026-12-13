// リリースのタグの形。`scripts/check-release-tag.mjs`（`release.yml` の `create-release`）と
// `releaseTag.test.ts` が同じ規則を使う。

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(0|[1-9]\d*))?$/;

/**
 * 版の数の上限。Windows の msi は版を WiX の `major.minor.patch.build` に直し、
 * 上限を超えるか `-` の後ろが数でないと束ねで落ちる（tauri-cli 2.13.0 の
 * `crates/tauri-bundler/src/bundle/windows/msi/mod.rs` の `validate_wix_version` と `convert_version`）。
 * 落ちるのは Windows のジョブだけで、ほかの OS の資産が載ったリリースは公開されたまま残る。
 */
const LIMITS = { major: 255, minor: 255, patch: 65535, preRelease: 65535 } as const;

/**
 * タグがリリースに使えない理由を返す。使えるなら null。
 */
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
