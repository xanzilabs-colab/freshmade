const DEFAULT_PAGE_SIZE = 500;

export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  options: { pageSize?: number; maxRows?: number } = {},
): Promise<{ data: T[]; error: unknown | null }> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const maxRows = options.maxRows ?? Number.POSITIVE_INFINITY;
  const rows: T[] = [];

  for (let from = 0; from < maxRows; from += pageSize) {
    const requestedRows = Math.min(pageSize, maxRows - from);
    const { data, error } = await fetchPage(from, from + requestedRows - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if (!data || data.length < requestedRows) break;
  }

  return { data: rows, error: null };
}

export function isPostgrestCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
