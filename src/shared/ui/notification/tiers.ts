import { CircleAlert, Info, OctagonX, TriangleAlert } from "lucide-react";
import type { VisibleTier } from "@/shared/lib/notification/types";

export const TIER_ICONS: Record<VisibleTier, typeof Info> = {
  info: Info,
  warning: TriangleAlert,
  danger: CircleAlert,
  fatal: OctagonX,
};

export const TIER_ROLES: Record<VisibleTier, "status" | "alert"> = {
  info: "status",
  warning: "status",
  danger: "alert",
  fatal: "alert",
};
