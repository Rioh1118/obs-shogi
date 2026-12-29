import type { KifuHeaderField } from "@/entities/kifu/lib/kifuHeaderFields";

export const headerInputId = (field: KifuHeaderField) => `kifu-header-${field}`;
