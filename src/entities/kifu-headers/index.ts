export type { GameInfo } from "@/entities/kifu-headers/model/types";
export type { HeaderRead, HeaderRequest } from "@/shared/api/wire.gen";
export { gameInfoOf } from "@/entities/kifu-headers/lib/gameInfo";
export { readKifuHeaders } from "@/entities/kifu-headers/api/tauri";
