import type { KifuLoadFailure } from "@/entities/game";
import { describeKifuLoadFailure, kifuLoadFailureTier } from "@/entities/game/lib/kifuLoadFailure";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import { getBaseName } from "@/shared/lib/path";

/** 棋譜を盤に表示できなかった場合の通知を返す。 */
export function kifuUnloadableNotice(path: string, failure: KifuLoadFailure): NotifyRequest {
  return {
    tier: kifuLoadFailureTier(failure),
    presentation: "modal",
    dedupeKey: `kifu-unloadable:${path}`,
    title: `「${getBaseName(path)}」を盤に並べられませんでした`,
    body:
      `${describeKifuLoadFailure(failure)}` +
      "直してから開き直すか、別の棋譜を選択してください。" +
      "盤に前の棋譜が残っている場合、その棋譜は表示だけになり、編集しても保存されません——" +
      "続けて編集するには、その棋譜をツリーでもう一度選択してください。",
  };
}
