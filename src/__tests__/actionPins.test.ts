import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, workflowFiles } from "@/__tests__/walk";

/**
 * ワークフローが読む action を、commit SHA で留めること。
 *
 * タグやブランチは action の作者のリポジトリで付け替えられる。`release.yml` の `build` は
 * 更新器の署名の鍵を受け取り、署名した更新は `latest.json` を通って既存の利用者に入る。
 * 同じジョブで動く action が1つでも付け替わると、このリポジトリのコミット無しに
 * 配布物の中身が変わる（GitHub Docs「Secure use reference」の「Using third-party actions」）。
 */

const USES = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/;
const PINNED = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;
const VERSION_NOTE = /^\s+#\s+\S/;

type Use = { where: string; ref: string; rest: string; step: string };

function uses(): Use[] {
  return workflowFiles().flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, index, lines) => {
        const hit = USES.exec(line);
        return hit
          ? [
              {
                where: `${relative(REPO_ROOT, file)}:${index + 1}`,
                ref: hit[1],
                rest: hit[2],
                step: restOfStep(lines, index),
              },
            ]
          : [];
      }),
  );
}

/** `uses:` の行から、同じ手順の終わり（次の `- ` か、浅い字下げ）までの行 */
function restOfStep(lines: string[], at: number): string {
  const depth = lines[at].search(/\S/);
  const end = lines.findIndex(
    (line, i) => i > at && line.trim() !== "" && (line.search(/\S/) < depth || /^\s*- /.test(line)),
  );
  return lines.slice(at + 1, end === -1 ? lines.length : end).join("\n");
}

/**
 * `dtolnay/rust-toolchain` は版をブランチ名で選ぶ action で、ブランチの先端は master の履歴に無い。
 * 作者の README（「Choice of full-length commit SHA」）は、master の履歴に無い SHA は
 * いずれ消えてワークフローが落ちると書く。master の SHA で留めると版の既定が無いので、
 * `toolchain:` を渡す。
 */
const NEEDS_TOOLCHAIN_INPUT = "dtolnay/rust-toolchain@";

/** 同じリポジトリの中の action（`./`）と docker のイメージは、留める先が別なので見ない */
const isExternalAction = (ref: string): boolean =>
  !ref.startsWith("./") && !ref.startsWith("docker://");

describe("ワークフローの action を commit SHA で留める", () => {
  it("uses を拾えている", () => {
    expect(uses().filter((u) => isExternalAction(u.ref)).length).toBeGreaterThan(0);
  });

  it("外の action は 40桁の commit SHA で留めてある", () => {
    const loose = uses()
      .filter((u) => isExternalAction(u.ref) && !PINNED.test(u.ref))
      .map((u) => `${u.where} ${u.ref}`);

    expect(
      loose,
      [
        "タグやブランチは作者の側で付け替えられる。",
        "`gh api repos/<owner>/<repo>/commits/<タグ> --jq .sha` で SHA を引き、",
        "`uses: <owner>/<repo>@<SHA> # <版>` の形で書くこと。",
      ].join("\n"),
    ).toEqual([]);
  });

  it("留めた SHA の横に版が書いてある", () => {
    const bare = uses()
      .filter((u) => isExternalAction(u.ref) && PINNED.test(u.ref) && !VERSION_NOTE.test(u.rest))
      .map((u) => `${u.where} ${u.ref}`);

    expect(bare, "SHA だけでは何の版か読めない。`# v4.4.0` の形で横に書くこと").toEqual([]);
  });

  it("rust-toolchain は master の SHA で留め、toolchain を渡す", () => {
    const toolchainSteps = uses().filter((u) => u.ref.startsWith(NEEDS_TOOLCHAIN_INPUT));
    expect(toolchainSteps.length, "rust-toolchain の uses を拾えていない").toBeGreaterThan(0);

    const missing = toolchainSteps
      .filter((u) => !/^\s+toolchain:\s*\S/m.test(u.step))
      .map((u) => `${u.where} ${u.ref}`);
    expect(
      missing,
      "ブランチ（stable など）の先端の SHA は消える。master の SHA で留め、with: に toolchain: を書くこと",
    ).toEqual([]);
  });
});
