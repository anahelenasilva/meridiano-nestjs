export type WithBookmark<T> = T & { is_bookmarked: boolean };

export function attachBookmarks<T extends object>(
  items: readonly T[],
  getArticleId: (item: T) => string,
  bookmarkedArticleIds: ReadonlySet<string>,
): WithBookmark<T>[] {
  return items.map((item) => ({
    ...item,
    is_bookmarked: bookmarkedArticleIds.has(getArticleId(item)),
  }));
}
