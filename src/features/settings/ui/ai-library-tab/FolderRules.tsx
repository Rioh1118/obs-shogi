type Rule = { place: string; what: string; example: string };

/** 名前は公式サイトのガイドの例に揃える */
const RULES: Rule[] = [
  { place: "engines/", what: "エンジン", example: "YaneuraOu-…" },
  { place: "<名前>/eval/", what: "評価関数", example: "nn.bin" },
  { place: "<名前>/book/", what: "定跡（任意）", example: "user_book1.db" },
];

type TreeNode = { name: string; note?: string; children?: TreeNode[] };

/** 例の木。入れ子のリストで組み、読み上げでもどのフォルダの中かが伝わるようにする */
const TREE: TreeNode = {
  name: "shogi-ai/",
  note: "エンジンのフォルダ（名前は自由）",
  children: [
    {
      name: "engines/",
      children: [{ name: "YaneuraOu_NNUE_halfkp_256x2_32_32-V900Git_APPLEM1", note: "エンジン" }],
    },
    {
      name: "suisho5/",
      note: "評価関数と定跡のフォルダ（名前は自由。いくつでも作成できます）",
      children: [
        {
          name: "eval/",
          children: [
            { name: "nn.bin", note: "評価関数" },
            { name: "eval_options.txt", note: "評価関数の推奨設定（あれば）" },
          ],
        },
        { name: "book/", children: [{ name: "user_book1.db", note: "定跡（任意）" }] },
      ],
    },
  ],
};

function TreeItem({ node }: { node: TreeNode }) {
  return (
    <li>
      <span className="folderRules__treeLine">
        <span className="folderRules__mono">{node.name}</span>
        {node.note && <span className="folderRules__treeNote">{node.note}</span>}
      </span>
      {node.children && (
        <ul className="folderRules__tree">
          {node.children.map((child) => (
            <TreeItem key={child.name} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 何をどこに置くかの決まりと、例の木 */
export function FolderRules() {
  return (
    <div className="folderRules">
      <table className="folderRules__table">
        <thead>
          <tr>
            <th scope="col">置く場所</th>
            <th scope="col">置くもの</th>
            <th scope="col">例</th>
          </tr>
        </thead>
        <tbody>
          {RULES.map(({ place, what, example }) => (
            <tr key={place}>
              <td className="folderRules__mono">{place}</td>
              <td>{what}</td>
              <td className="folderRules__mono folderRules__example">{example}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="folderRules__note">
        エンジンは engines/ の直下か、1階層下のフォルダに置きます。eval_options.txt は eval/
        に置きます。
      </p>

      <ul className="folderRules__tree folderRules__tree--root" aria-label="例">
        <TreeItem node={TREE} />
      </ul>
    </div>
  );
}
