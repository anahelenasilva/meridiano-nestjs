export interface ChannelCategoryMapping {
  channelId: string;
  categoryNames: string[];
}

export interface ChannelRow {
  id: string;
  channelId: string;
}

export interface CategoryRow {
  id: string;
  name: string;
}

export interface ChannelCategoryPair {
  channelId: string;
  categoryId: string;
}

export interface ChannelCategoryBackfillResolution {
  pairs: ChannelCategoryPair[];
  unmatchedCategoryNames: string[];
}

export function resolveChannelCategoryBackfill(
  mappings: readonly ChannelCategoryMapping[],
  channels: readonly ChannelRow[],
  categories: readonly CategoryRow[],
): ChannelCategoryBackfillResolution {
  const internalIdByExternalChannelId = new Map(
    channels.map((channel) => [channel.channelId, channel.id] as const),
  );
  const categoryIdByLowerName = new Map(
    categories.map(
      (category) => [category.name.toLowerCase(), category.id] as const,
    ),
  );

  const pairs: ChannelCategoryPair[] = [];
  const unmatchedCategoryNames: string[] = [];

  for (const mapping of mappings) {
    const internalChannelId = internalIdByExternalChannelId.get(
      mapping.channelId,
    );
    if (!internalChannelId) continue;

    for (const categoryName of mapping.categoryNames) {
      const categoryId = categoryIdByLowerName.get(categoryName.toLowerCase());
      if (!categoryId) {
        unmatchedCategoryNames.push(categoryName);
        continue;
      }

      pairs.push({ channelId: internalChannelId, categoryId });
    }
  }

  return { pairs, unmatchedCategoryNames };
}
