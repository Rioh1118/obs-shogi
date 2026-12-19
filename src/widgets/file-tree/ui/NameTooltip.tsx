import { NAME_TOOLTIP_ID } from "@/widgets/file-tree/ui/nameTooltipControl";

/** ツリーの行の名前の全文を出す吹き出し。出し入れは `nameTooltipControl` の関数で、行の `NodeName` が呼ぶ */
function NameTooltip() {
  return <div id={NAME_TOOLTIP_ID} popover="manual" className="filetree-tooltip" role="tooltip" />;
}

export default NameTooltip;
