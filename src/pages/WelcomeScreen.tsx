import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import "@/pages/WelcomeScreen.scss";

const FORMATS = KIFU_FORMAT_OPTIONS.map((option) => `.${option.value}`);

function WelcomeScreen() {
  const { openModal } = useURLParams();
  const createKey = useCommandKey("kifu.create");
  const playKey = useCommandKey("game.start");

  return (
    <div className="welcome-screen">
      <div className="welcome-screen__content">
        <img className="welcome-screen__mark" src="/icon.svg" alt="" width={594} height={691} />
        <h2 className="welcome-screen__title">棋譜を選択するか、作成してください</h2>
        <p className="welcome-screen__description">
          左のファイルツリーから棋譜を選択すると、
          <br /> こちらに盤が出ます
        </p>

        <Button
          className="welcome-screen__create"
          tone="primary"
          size="lg"
          title={createKey ? withKey("棋譜を作成", createKey) : undefined}
          onClick={() => openModal("create-file")}
        >
          棋譜を作成
        </Button>
        <Button
          className="welcome-screen__play"
          size="lg"
          title={playKey ? withKey("対局を始める", playKey) : undefined}
          onClick={() => openModal("game-start")}
        >
          対局を始める
        </Button>

        <p className="welcome-screen__formats">
          {FORMATS.map((format) => (
            <span key={format}>{format}</span>
          ))}
        </p>
      </div>
    </div>
  );
}

export default WelcomeScreen;
