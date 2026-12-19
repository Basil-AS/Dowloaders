export const WORKSPACE_MARKET_GROUP_ORDER = [
  {
    key: 'russia',
    ids: ['ozon', 'wb', 'ali', 'yandexmarket', 'lavka', 'dns', 'citilink', 'vkusvill', 'perekrestok', 'ulybka', 'ggsel', 'plati'],
  },
  {
    key: 'uae',
    ids: ['amazon', 'noon', 'carrefour', 'jumbo', 'virgin', 'sharafdg', 'emax'],
  },
] as const;

export type WorkspaceMarketGroupKey = typeof WORKSPACE_MARKET_GROUP_ORDER[number]['key'];
export type WorkspaceMarketEntry = { id: string };

/** Arrange registered marketplace integrations in the order specified by the Workspace Figma frame. */
export function groupWorkspaceMarketEntries<T extends WorkspaceMarketEntry>(entries: readonly T[]) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const orderedIds = new Set<string>(WORKSPACE_MARKET_GROUP_ORDER.flatMap(group => group.ids));
  return {
    groups: WORKSPACE_MARKET_GROUP_ORDER.map(group => ({
      key: group.key,
      items: group.ids.flatMap(id => {
        const entry = byId.get(id);
        return entry ? [entry] : [];
      }),
    })),
    // Keep newly registered providers visible until their design group is added.
    unassigned: entries.filter(entry => !orderedIds.has(entry.id)),
  };
}
