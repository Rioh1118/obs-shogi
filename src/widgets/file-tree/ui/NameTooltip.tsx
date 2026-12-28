import { NAME_TOOLTIP_ID } from "@/widgets/file-tree/ui/nameTooltipControl";

function NameTooltip() {
  return <div id={NAME_TOOLTIP_ID} popover="manual" className="filetree-tooltip" role="tooltip" />;
}

export default NameTooltip;
