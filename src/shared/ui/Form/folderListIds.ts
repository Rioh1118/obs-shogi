export const folderListId = (fieldId: string) => `${fieldId}-list`;

/** @param at 最初の見出しの行から数えた番号 */
export const folderOptionId = (fieldId: string, at: number) => `${fieldId}-opt-${at}`;
