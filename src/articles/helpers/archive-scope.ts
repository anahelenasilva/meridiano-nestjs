export type ArchiveScope = 'active' | 'archived' | 'all';

const VALID_SCOPES: readonly ArchiveScope[] = ['active', 'archived', 'all'];

export function archiveClause(
  scope: ArchiveScope,
  column = 'archived_at',
): string {
  switch (scope) {
    case 'active':
      return `${column} IS NULL`;
    case 'archived':
      return `${column} IS NOT NULL`;
    case 'all':
      return '';
  }
}

export function parseArchiveScope(value: unknown): ArchiveScope | null {
  if (value === undefined || value === null || value === '') {
    return 'active';
  }

  return VALID_SCOPES.includes(value as ArchiveScope)
    ? (value as ArchiveScope)
    : null;
}
