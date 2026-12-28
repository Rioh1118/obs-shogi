import { Color } from "@/shared/lib/shogi/values";
import { GOTE_LABEL, SENTE_LABEL, turnBadgeText } from "@/shared/lib/turn";
import type { PreviewData } from "@/entities/position/model/preview";
import BoardPreview from "@/entities/position/ui/BoardPreview";
import HandRow from "@/entities/position/ui/HandRow";
import "@/entities/position/ui/PositionPreviewPane.scss";

type Props = {
  previewData: PreviewData | null;
};

/**
 * 局面のプレビュー。盤、手番、持ち駒を表示する。盤は、親の要素の幅と高さに収まる大きさになるので、
 * 使用する側で高さを指定する。`previewData` の `null` は、局面を読み込んでいる途中であることを
 * 表す。
 */
function PositionPreviewPane({ previewData }: Props) {
  return (
    <div className="position-preview">
      <div className="position-preview__stack">
        <p className="position-preview__turn">{previewData && turnBadgeText(previewData.turn)}</p>

        <div className="position-preview__board">
          {previewData ? (
            <BoardPreview pieces={previewData.board} />
          ) : (
            <p className="position-preview__wait">局面を読み込み中…</p>
          )}
        </div>

        <div className="position-preview__hands">
          {previewData && (
            <>
              <HandRow label={SENTE_LABEL} kinds={previewData.hands[Color.Black]} />
              <HandRow label={GOTE_LABEL} kinds={previewData.hands[Color.White]} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default PositionPreviewPane;
