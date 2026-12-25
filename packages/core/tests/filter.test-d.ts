/**
 * @file filter.test-d.ts
 * @description Type-level contract of TypedFilterQuery, compiled by `pnpm test:types`.
 */
import type { TypedFilterQuery } from '../src/index.js';

interface Article extends Record<string, unknown> {
  category: 'tech' | 'science';
  year: number;
  tags: string[];
  note?: string;
}
type Filter = TypedFilterQuery<Pick<Article, 'category' | 'year' | 'tags' | 'note'>>;

export const accepted: Filter[] = [
  { category: 'tech', year: 2021 },
  { year: { $gte: 2020, $lt: 2023, $ne: 2021 } },
  { category: { $eq: 'tech' }, tags: { $in: ['ml', 'ai'] } },
  { category: { $in: ['tech', 'science'] }, note: { $contains: 'draft' } },
  { $and: [{ year: { $gt: 2020 } }, { $or: [{ category: 'tech' }, { note: { $startsWith: 'x' } }] }] },
];

export const untyped: TypedFilterQuery = { year: { $gte: 2020, $lt: 2023 }, $or: [{ a: 1 }, { b: { $exists: true } }] };

// @ts-expect-error a field that does not exist
export const unknownField: Filter = { categry: 'tech' };
// @ts-expect-error a value outside the union
export const wrongValue: Filter = { category: { $eq: 'sports' } };
// @ts-expect-error a number operator on a string field
export const wrongOperator: Filter = { note: { $gt: 3 } };
// @ts-expect-error an operator that does not exist
export const unknownOperator: Filter = { year: { $before: 2023 } };
// @ts-expect-error $or takes a list
export const orWithoutList: Filter = { $or: { year: 2020 } };
