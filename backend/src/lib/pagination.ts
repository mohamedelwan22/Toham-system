/**
 * قراءة الترقيم من الـquery.
 *
 * من غير `page` بترجّع null، يعني المسار يحافظ على سلوكه القديم (كل الصفوف)
 * فالواجهات القديمة ما تتكسرش، وأي شاشة عايزة ترقيم بتبعت `page` و`pageSize`.
 */
export type Page = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
};

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export function readPage(query: Record<string, unknown>): Page | null {
  const raw = query.page;
  if (raw === undefined || raw === null || raw === '') return null;

  const page = Math.max(1, Math.trunc(Number(raw)) || 1);
  const sizeRaw = Math.trunc(Number(query.pageSize));
  const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0
    ? Math.min(MAX_PAGE_SIZE, sizeRaw)
    : DEFAULT_PAGE_SIZE;

  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function pageMeta(paging: Page, total: number): { page: number; pages: number; total: number } {
  return {
    page: paging.page,
    pages: Math.max(1, Math.ceil(total / paging.pageSize)),
    total,
  };
}
