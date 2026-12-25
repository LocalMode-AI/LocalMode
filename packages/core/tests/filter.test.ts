import { describe, it, expect } from 'vitest';
import { matchesFilter, applyFilter } from '../src/query/filter.js';
import { createVectorDB, ValidationError } from '../src/index.js';

describe('matchesFilter', () => {
  describe('exact match', () => {
    it('should match exact string values', () => {
      expect(matchesFilter({ category: 'notes' }, { category: 'notes' })).toBe(true);
      expect(matchesFilter({ category: 'notes' }, { category: 'other' })).toBe(false);
    });

    it('should match exact number values', () => {
      expect(matchesFilter({ count: 5 }, { count: 5 })).toBe(true);
      expect(matchesFilter({ count: 5 }, { count: 10 })).toBe(false);
    });

    it('should match exact boolean values', () => {
      expect(matchesFilter({ active: true }, { active: true })).toBe(true);
      expect(matchesFilter({ active: true }, { active: false })).toBe(false);
    });

    it('should match null values', () => {
      expect(matchesFilter({ value: null }, { value: null })).toBe(true);
      expect(matchesFilter({ value: 'not null' }, { value: null })).toBe(false);
    });
  });

  describe('$in operator', () => {
    it('should match values in array', () => {
      expect(matchesFilter({ tag: 'a' }, { tag: { $in: ['a', 'b', 'c'] } })).toBe(true);
      expect(matchesFilter({ tag: 'd' }, { tag: { $in: ['a', 'b', 'c'] } })).toBe(false);
    });
  });

  describe('$nin operator', () => {
    it('should match values not in array', () => {
      expect(matchesFilter({ tag: 'd' }, { tag: { $nin: ['a', 'b', 'c'] } })).toBe(true);
      expect(matchesFilter({ tag: 'a' }, { tag: { $nin: ['a', 'b', 'c'] } })).toBe(false);
    });
  });

  describe('comparison operators', () => {
    it('$gt should match greater than', () => {
      expect(matchesFilter({ count: 10 }, { count: { $gt: 5 } })).toBe(true);
      expect(matchesFilter({ count: 5 }, { count: { $gt: 5 } })).toBe(false);
      expect(matchesFilter({ count: 3 }, { count: { $gt: 5 } })).toBe(false);
    });

    it('$gte should match greater than or equal', () => {
      expect(matchesFilter({ count: 10 }, { count: { $gte: 5 } })).toBe(true);
      expect(matchesFilter({ count: 5 }, { count: { $gte: 5 } })).toBe(true);
      expect(matchesFilter({ count: 3 }, { count: { $gte: 5 } })).toBe(false);
    });

    it('$lt should match less than', () => {
      expect(matchesFilter({ count: 3 }, { count: { $lt: 5 } })).toBe(true);
      expect(matchesFilter({ count: 5 }, { count: { $lt: 5 } })).toBe(false);
      expect(matchesFilter({ count: 10 }, { count: { $lt: 5 } })).toBe(false);
    });

    it('$lte should match less than or equal', () => {
      expect(matchesFilter({ count: 3 }, { count: { $lte: 5 } })).toBe(true);
      expect(matchesFilter({ count: 5 }, { count: { $lte: 5 } })).toBe(true);
      expect(matchesFilter({ count: 10 }, { count: { $lte: 5 } })).toBe(false);
    });
  });

  describe('$ne operator', () => {
    it('should match not equal values', () => {
      expect(matchesFilter({ status: 'active' }, { status: { $ne: 'deleted' } })).toBe(true);
      expect(matchesFilter({ status: 'deleted' }, { status: { $ne: 'deleted' } })).toBe(false);
    });
  });

  describe('$exists operator', () => {
    it('should check field existence', () => {
      expect(matchesFilter({ name: 'John' }, { name: { $exists: true } })).toBe(true);
      expect(matchesFilter({}, { name: { $exists: true } })).toBe(false);
      expect(matchesFilter({}, { name: { $exists: false } })).toBe(true);
      expect(matchesFilter({ name: 'John' }, { name: { $exists: false } })).toBe(false);
    });
  });

  describe('multiple conditions', () => {
    it('should match all conditions (AND)', () => {
      const metadata = { category: 'notes', count: 10, active: true };
      
      expect(matchesFilter(metadata, { category: 'notes', count: 10 })).toBe(true);
      expect(matchesFilter(metadata, { category: 'notes', count: 5 })).toBe(false);
      expect(matchesFilter(metadata, { category: 'notes', count: { $gt: 5 }, active: true })).toBe(true);
    });
  });

  describe('edge cases', () => {
    it('should return true for empty filter', () => {
      expect(matchesFilter({ any: 'value' }, {})).toBe(true);
    });

    it('should return false for undefined metadata with non-empty filter', () => {
      expect(matchesFilter(undefined, { category: 'notes' })).toBe(false);
    });

    it('should return true for undefined metadata with empty filter', () => {
      expect(matchesFilter(undefined, {})).toBe(true);
    });
  });
});

describe('matchesFilter: every operator in a condition counts', () => {
  const years = [2019, 2020, 2021, 2022, 2023, 2024];
  const matching = (condition: Record<string, unknown>) => years.filter((year) => matchesFilter({ year }, { year: condition }));

  it('applies both ends of a range, in any order', () => {
    expect(matching({ $gt: 2020, $lt: 2023 })).toEqual([2021, 2022]);
    expect(matching({ $lt: 2023, $gt: 2020 })).toEqual([2021, 2022]);
    expect(matching({ $gte: 2020, $lte: 2022 })).toEqual([2020, 2021, 2022]);
  });

  it('combines a range with $ne, $in and $nin', () => {
    expect(matching({ $gte: 2020, $ne: 2021, $lte: 2022 })).toEqual([2020, 2022]);
    expect(matching({ $in: [2019, 2021, 2024], $gt: 2020 })).toEqual([2021, 2024]);
    expect(matching({ $nin: [2022], $gte: 2021, $lt: 2024 })).toEqual([2021, 2023]);
    expect(matching({ $exists: true, $lt: 2020 })).toEqual([2019]);
  });
});

describe('matchesFilter: documented operators', () => {
  it('$eq matches equal values, including objects and null', () => {
    expect(matchesFilter({ status: 'active' }, { status: { $eq: 'active' } })).toBe(true);
    expect(matchesFilter({ status: 'archived' }, { status: { $eq: 'active' } })).toBe(false);
    expect(matchesFilter({}, { status: { $eq: 'active' } })).toBe(false);
    expect(matchesFilter({ owner: { id: 1 } }, { owner: { $eq: { id: 1 } } })).toBe(true);
    expect(matchesFilter({ owner: null }, { owner: { $eq: null } })).toBe(true);
  });

  it('$contains and $startsWith match strings only', () => {
    expect(matchesFilter({ text: 'on machine learning' }, { text: { $contains: 'machine' } })).toBe(true);
    expect(matchesFilter({ text: 'on gardening' }, { text: { $contains: 'machine' } })).toBe(false);
    expect(matchesFilter({ text: 42 }, { text: { $contains: '4' } })).toBe(false);
    expect(matchesFilter({ name: 'doc-1' }, { name: { $startsWith: 'doc-' } })).toBe(true);
    expect(matchesFilter({ name: 'my doc-1' }, { name: { $startsWith: 'doc-' } })).toBe(false);
    expect(matchesFilter({}, { name: { $startsWith: 'doc-' } })).toBe(false);
  });

  it('$in and $nin look inside an array field', () => {
    expect(matchesFilter({ tags: ['ml', 'web'] }, { tags: { $in: ['ml', 'ai'] } })).toBe(true);
    expect(matchesFilter({ tags: ['web'] }, { tags: { $in: ['ml', 'ai'] } })).toBe(false);
    expect(matchesFilter({ tags: ['ml', 'web'] }, { tags: { $nin: ['ml'] } })).toBe(false);
    expect(matchesFilter({ tags: ['web'] }, { tags: { $nin: ['ml'] } })).toBe(true);
  });

  it('$and and $or combine filters, nest, and add to the other fields', () => {
    const doc = { category: 'technology', year: 2024, status: 'final' };
    expect(matchesFilter(doc, { $and: [{ category: { $eq: 'technology' } }, { year: { $gte: 2023 } }] })).toBe(true);
    expect(matchesFilter(doc, { $and: [{ category: { $eq: 'technology' } }, { year: { $gte: 2025 } }] })).toBe(false);
    expect(matchesFilter(doc, { $or: [{ year: { $lt: 2000 } }, { status: 'final' }] })).toBe(true);
    expect(matchesFilter(doc, { $or: [{ year: { $lt: 2000 } }, { status: 'draft' }] })).toBe(false);
    expect(matchesFilter(doc, { status: 'draft', $or: [{ year: 2024 }, { year: 2025 }] })).toBe(false);
    expect(matchesFilter(doc, { $or: [{ $and: [{ year: 2024 }, { status: 'final' }] }, { year: 1999 }] })).toBe(true);
  });

  it('still compares a plain nested object by value', () => {
    expect(matchesFilter({ owner: { id: 1 } }, { owner: { id: 1 } })).toBe(true);
    expect(matchesFilter({ owner: { id: 2 } }, { owner: { id: 1 } })).toBe(false);
  });
});

describe('matchesFilter: a filter it cannot read is an error, never a match', () => {
  it.each([
    ['an unknown operator', { year: { $gte: 2020, $before: 2023 } }],
    ['an operator mixed with a plain key', { year: { $gte: 2020, max: 2023 } }],
    ['an unknown top-level operator', { $not: [{ year: 2020 }] }],
    ['an empty $and', { $and: [] }],
    ['an empty $or', { $or: [] }],
    ['an $or that is not a list', { $or: { year: 2020 } }],
    ['an $in that is not a list', { year: { $in: 2020 } }],
  ])('rejects %s', (_name, filter) => {
    expect(() => matchesFilter({ year: 2021 }, filter as Record<string, unknown>)).toThrow(ValidationError);
  });
});

describe('applyFilter', () => {
  const items = [
    { id: '1', metadata: { category: 'notes', count: 5 } },
    { id: '2', metadata: { category: 'notes', count: 10 } },
    { id: '3', metadata: { category: 'photos', count: 3 } },
    { id: '4', metadata: { category: 'photos', count: 8 } },
  ];

  it('should filter items by exact match', () => {
    const result = applyFilter(items, { category: 'notes' });
    expect(result.length).toBe(2);
    expect(result.map(r => r.id)).toEqual(['1', '2']);
  });

  it('should filter items by comparison', () => {
    const result = applyFilter(items, { count: { $gt: 5 } });
    expect(result.length).toBe(2);
    expect(result.map(r => r.id)).toEqual(['2', '4']);
  });

  it('should filter by multiple conditions', () => {
    const result = applyFilter(items, { category: 'photos', count: { $gt: 5 } });
    expect(result.length).toBe(1);
    expect(result[0].id).toBe('4');
  });

  it('should return all items for undefined filter', () => {
    const result = applyFilter(items, undefined);
    expect(result.length).toBe(4);
  });
});


describe('filters in a VectorDB', () => {
  const vector = (i: number) => new Float32Array([Math.cos(i), Math.sin(i), 0.5]);
  const years = [2019, 2020, 2021, 2022, 2023, 2024];
  const open = async () => {
    const db = await createVectorDB<{ year: number; source: string }>({ name: `filters-${Math.random()}`, dimensions: 3, storage: 'memory' });
    await db.addMany(years.map((year, i) => ({ id: String(year), vector: vector(i), metadata: { year, source: i % 2 ? 'b.pdf' : 'a.pdf' } })));
    return db;
  };
  const left = async (db: Awaited<ReturnType<typeof open>>) => {
    const found = await Promise.all(years.map((year) => db.get(String(year))));
    return found.flatMap((doc) => (doc ? [doc.metadata!.year] : []));
  };

  it('deleteWhere with a range deletes only the range', async () => {
    const db = await open();
    expect(await db.deleteWhere({ year: { $gt: 2020, $lt: 2023 } })).toBe(2);
    expect(await left(db)).toEqual([2019, 2020, 2023, 2024]);
    await db.close();
  });

  it('deleteWhere with $and deletes what matches both', async () => {
    const db = await open();
    expect(await db.deleteWhere({ $and: [{ source: { $eq: 'a.pdf' } }, { year: { $gte: 2021 } }] })).toBe(2);
    expect(await left(db)).toEqual([2019, 2020, 2022, 2024]);
    await db.close();
  });

  it('deleteWhere with an unreadable filter deletes nothing', async () => {
    const db = await open();
    const typo = { source: 'a.pdf', year: { $before: 2023 } } as unknown as { source: string };
    await expect(db.deleteWhere(typo)).rejects.toThrow(ValidationError);
    expect(await left(db)).toEqual(years);
    await db.close();
  });

  it('search applies the whole range, and rejects an unreadable filter', async () => {
    const db = await open();
    const hits = await db.search(vector(2), { k: 10, filter: { year: { $gte: 2021, $lte: 2022 } } });
    expect(hits.map((hit) => hit.metadata!.year).sort()).toEqual([2021, 2022]);
    const typo = { $or: [] } as unknown as { source: string };
    await expect(db.search(vector(2), { k: 10, filter: typo })).rejects.toThrow(ValidationError);
    await db.close();
  });
});
