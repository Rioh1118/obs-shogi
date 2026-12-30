type Rule = { place: string; what: string; example: string };

const RULES: Rule[] = [
  { place: "engines/", what: "エンジン", example: "YaneuraOu-…" },
  { place: "名前/eval/", what: "評価関数", example: "nn.bin" },
  { place: "名前/book/", what: "定跡（任意）", example: "user_book1.db" },
];

export function FolderRules() {
  return (
    <div className="folderRules">
      <h4 className="engineFolder__label">フォルダの決まり</h4>
      <table className="folderRules__table">
        <thead>
          <tr>
            <th scope="col">場所</th>
            <th scope="col">入れるもの</th>
            <th scope="col">例</th>
          </tr>
        </thead>
        <tbody>
          {RULES.map(({ place, what, example }) => (
            <tr key={place}>
              <td>{place}</td>
              <td>{what}</td>
              <td className="folderRules__example">{example}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="folderRules__note">
        {"エンジンは engines/ の直下か、1階層下のフォルダに入れます。" +
          "評価関数の推奨設定（eval_options.txt）がある場合は、eval/ に入れます。"}
      </p>
    </div>
  );
}
