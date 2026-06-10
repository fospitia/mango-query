import { expect, test, describe } from "vitest";
import { InMemoryFilter } from "./memory.js";

describe("InMemoryFilter matches", () => {
  test("should match implicit equality", () => {
    const item = { name: "Juan", age: 30 };
    expect(InMemoryFilter.matches(item, { name: "Juan" })).toBe(true);
    expect(InMemoryFilter.matches(item, { name: "Pedro" })).toBe(false);
  });

  test("should match nested fields via dot notation and objects", () => {
    const item = { imdb: { rating: 8.5, votes: 1000 } };
    expect(InMemoryFilter.matches(item, { "imdb.rating": 8.5 })).toBe(true);
    expect(InMemoryFilter.matches(item, { imdb: { rating: 8.5 } })).toBe(true);
    expect(InMemoryFilter.matches(item, { imdb: { rating: { $gte: 8.0 } } })).toBe(true);
  });

  test("should match comparison and operator constraints", () => {
    const item = { age: 30, tags: ["js", "ts"], code: 10 };
    expect(InMemoryFilter.matches(item, { age: { $gt: 20, $lte: 30 } })).toBe(true);
    expect(InMemoryFilter.matches(item, { age: { $type: "number" } })).toBe(true);
    expect(InMemoryFilter.matches(item, { code: { $mod: [5, 0] } })).toBe(true);
    expect(InMemoryFilter.matches(item, { tags: { $in: ["ts"] } })).toBe(true);
    expect(InMemoryFilter.matches(item, { tags: { $size: 2 } })).toBe(true);
  });
});

describe("InMemoryFilter pagination, sorting and projection", () => {
  const data = [
    { tenantId: "t1", id: "101", name: "A", category: "high", age: 25 },
    { tenantId: "t1", id: "102", name: "B", category: "low", age: 40 },
    { tenantId: "t1", id: "103", name: "A", category: "medium", age: 30 },
    { tenantId: "t1", id: "104", name: "C", category: "low", age: 18 },
    { tenantId: "t1", id: "105", name: "A", category: "high", age: 35 },
    { tenantId: "t1", id: "106", name: "A", category: "low", age: 20 }
  ];

  test("should filter and paginate page-by-page using single PK", () => {
    const query = { selector: { name: "A" } };
    const pk = "id";

    // Page 1: Limit = 2
    const page1 = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 2
    });

    expect(page1.docs).toEqual([
      { tenantId: "t1", id: "101", name: "A", category: "high", age: 25 },
      { tenantId: "t1", id: "103", name: "A", category: "medium", age: 30 }
    ]);
    expect(page1.bookmark).toBeDefined();

    const decodedBookmark = JSON.parse(Buffer.from(page1.bookmark!, "base64").toString("utf-8"));
    expect(decodedBookmark).toEqual({ id: "103" });

    // Page 2: Resume with bookmark
    const page2 = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 2,
      bookmark: page1.bookmark
    });

    expect(page2.docs).toEqual([
      { tenantId: "t1", id: "105", name: "A", category: "high", age: 35 },
      { tenantId: "t1", id: "106", name: "A", category: "low", age: 20 }
    ]);
    expect(page2.bookmark).toBeUndefined();
  });

  test("should filter and paginate page-by-page using composite PK", () => {
    const query = { selector: { name: "A" } };
    const pk = ["tenantId", "id"];

    // Page 1: Limit = 1
    const page1 = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 1
    });

    expect(page1.docs).toEqual([
      { tenantId: "t1", id: "101", name: "A", category: "high", age: 25 }
    ]);
    expect(page1.bookmark).toBeDefined();

    const decoded1 = JSON.parse(Buffer.from(page1.bookmark!, "base64").toString("utf-8"));
    expect(decoded1).toEqual({ tenantId: "t1", id: "101" });

    // Page 2: Resume
    const page2 = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 2,
      bookmark: page1.bookmark
    });

    expect(page2.docs).toEqual([
      { tenantId: "t1", id: "103", name: "A", category: "medium", age: 30 },
      { tenantId: "t1", id: "105", name: "A", category: "high", age: 35 }
    ]);
    expect(page2.bookmark).toBeDefined();
  });

  test("should apply sorting rules", () => {
    const query = {
      selector: { name: "A" },
      sort: [{ age: "asc" as const }]
    };
    const pk = "id";

    const result = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 3
    });

    // Sorted age: 20 (id 106), 25 (id 101), 30 (id 103), 35 (id 105)
    // First 3 should be 106, 101, 103
    expect(result.docs.map((d: any) => d.id)).toEqual(["106", "101", "103"]);
    expect(result.bookmark).toBeDefined();

    const decoded = JSON.parse(Buffer.from(result.bookmark!, "base64").toString("utf-8"));
    expect(decoded).toEqual({ id: "103" });

    // Next page should resume with id 105 (age 35)
    const nextPage = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 3,
      bookmark: result.bookmark
    });
    expect(nextPage.docs.map((d: any) => d.id)).toEqual(["105"]);
    expect(nextPage.bookmark).toBeUndefined();
  });

  test("should apply fields projections", () => {
    const query = {
      selector: { name: "A" },
      fields: ["id", "category"]
    };
    const pk = "id";

    const result = InMemoryFilter.filter({
      data,
      query,
      pk,
      limit: 2
    });

    expect(result.docs).toEqual([
      { id: "101", category: "high" },
      { id: "103", category: "medium" }
    ]);
    expect(result.bookmark).toBeDefined();
    const decoded = JSON.parse(Buffer.from(result.bookmark!, "base64").toString("utf-8"));
    expect(decoded).toEqual({ id: "103" });
  });
});
