import type { AppConfigFailure } from "@/entities/app-config";
import ChooseWorkspaceButton from "@/features/choose-workspace/ui/ChooseWorkspaceButton";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import preview from "@/assets/start-preview.webp";
import "@/pages/StartScreen.scss";

const NOTES = [
  {
    title: "ファイルは移動もコピーもしません",
    body: "編集した内容は、元のファイルに保存します。",
  },
  {
    title: ".kif、.ki2、.csa、.jkf を読み取ります",
    body: "中のフォルダにある棋譜も表示します。",
  },
  {
    title: "フォルダは後で変更できます",
    body: "「設定」の「ワークスペース」タブで変更します。",
  },
];

type Props = {
  /** 直前の失敗。ない場合は null */
  failure: AppConfigFailure | null;
  onChosen: () => void;
  onChooseFailed: (reason: string) => void;
};

/** ワークスペースのフォルダを選択する画面。 */
export default function StartScreen({ failure, onChosen, onChooseFailed }: Props) {
  return (
    <main className="start-screen">
      <section className="start-screen__choose">
        {failure && (
          <InlineNotice
            tier="danger"
            title={failure.title}
            body={`${failure.hint}\n${failure.detail}`}
          />
        )}
        <h1 className="start-screen__title">
          棋譜を保存するフォルダを
          <br />
          選択してください
        </h1>
        <ChooseWorkspaceButton onChosen={onChosen} onFailed={onChooseFailed} />
        <p className="start-screen__lead">空のフォルダも、棋譜があるフォルダも選択できます。</p>

        <ul className="start-screen__notes">
          {NOTES.map((note) => (
            <li key={note.title}>
              <strong>{note.title}</strong>
              <span>{note.body}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="start-screen__example">
        <h2 className="start-screen__example-title">選択した後の画面の例</h2>
        <p>選択したフォルダの中身が、左の一覧になります。棋譜を選択すると、盤に表示します。</p>
        <img
          className="start-screen__preview"
          src={preview}
          alt="左に棋譜の一覧、中央に盤、下に候補手を表示した作業画面"
        />
      </section>
    </main>
  );
}
