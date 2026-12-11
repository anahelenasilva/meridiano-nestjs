export interface ChannelIdentity {
  id: string;
  channelId: string;
}

export interface ChannelIdResolution {
  resolved: Map<string, string>;
  orphans: string[];
}

export function resolveChannelIds(
  storedChannelIds: readonly string[],
  channels: readonly ChannelIdentity[],
): ChannelIdResolution {
  const internalIds = new Set(channels.map((channel) => channel.id));
  const externalToInternal = new Map(
    channels.map((channel) => [channel.channelId, channel.id] as const),
  );

  const resolved = new Map<string, string>();
  const orphans: string[] = [];

  for (const stored of storedChannelIds) {
    if (internalIds.has(stored)) {
      resolved.set(stored, stored);
    } else if (externalToInternal.has(stored)) {
      resolved.set(stored, externalToInternal.get(stored)!);
    } else {
      orphans.push(stored);
    }
  }

  return { resolved, orphans };
}
