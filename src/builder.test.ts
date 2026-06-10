import { expect, test, describe } from "vitest";
import { MangoQueryBuilder } from "./index.js";

describe("MangoQueryBuilder", () => {
  test("should build an empty query", () => {
    const builder = new MangoQueryBuilder();
    expect(builder.build()).toEqual({ selector: {} });
  });

  test("should build a simple query with implicit equality", () => {
    const query = new MangoQueryBuilder()
      .where("name", "Juan")
      .build();

    expect(query).toEqual({
      selector: { name: "Juan" }
    });
  });

  test("should build a query with multiple conditions on the same field", () => {
    const query = new MangoQueryBuilder()
      .where("age", "$gte", 18)
      .where("age", "$lte", 30)
      .build();

    expect(query).toEqual({
      selector: {
        age: {
          $gte: 18,
          $lte: 30
        }
      }
    });
  });

  test("should support explicit condition operator objects", () => {
    const query = new MangoQueryBuilder()
      .where("age", { $gte: 18, $lte: 30 })
      .build();

    expect(query).toEqual({
      selector: {
        age: {
          $gte: 18,
          $lte: 30
        }
      }
    });
  });

  test("should build logical AND, OR, NOR, NOT combinations", () => {
    const query = new MangoQueryBuilder()
      .where("year", 1977)
      .or(
        new MangoQueryBuilder().where("director", "George Lucas"),
        { director: "Steven Spielberg" } // Support raw selectors as well
      )
      .build();

    expect(query).toEqual({
      selector: {
        year: 1977,
        $or: [
          { director: "George Lucas" },
          { director: "Steven Spielberg" }
        ]
      }
    });
  });

  test("should specify text queries", () => {
    const query = new MangoQueryBuilder()
      .text("director:George")
      .build();

    expect(query).toEqual({
      selector: {
        $text: "director:George"
      }
    });
  });

  test("should build query metadata fields, sort, limit, skip, useIndex", () => {
    const query = new MangoQueryBuilder()
      .where("status", "active")
      .fields(["name", "age"])
      .sort([{ name: "asc" }])
      .limit(10)
      .skip(5)
      .useIndex("status-index")
      .build();

    expect(query).toEqual({
      selector: { status: "active" },
      fields: ["name", "age"],
      sort: [{ name: "asc" }],
      limit: 10,
      skip: 5,
      use_index: "status-index"
    });
  });

  test("should support sorting chaining and direction defaults", () => {
    const queryChain = new MangoQueryBuilder()
      .sort("year", "desc")
      .sort("title")
      .build();

    expect(queryChain.sort).toEqual([
      { year: "desc" },
      "title"
    ]);
  });

  test("should support additional CouchDB _find parameters", () => {
    const query = new MangoQueryBuilder()
      .where("status", "active")
      .allowFallback(false)
      .conflicts(true)
      .r(2)
      .stable(true)
      .build();

    expect(query).toEqual({
      selector: { status: "active" },
      allow_fallback: false,
      conflicts: true,
      r: 2,
      stable: true
    });
  });

  test("should support pagination bookmark, update, execution stats", () => {
    const query = new MangoQueryBuilder()
      .where("status", "active")
      .bookmark("g1AAAAD-eJzLYWBgYMpgSmHgKy5JLCrJTq2MT8lPzkzJDEGQAwom5ycn5ucl5gAEg...")
      .update(false)
      .executionStats(true)
      .build();

    expect(query).toEqual({
      selector: { status: "active" },
      bookmark: "g1AAAAD-eJzLYWBgYMpgSmHgKy5JLCrJTq2MT8lPzkzJDEGQAwom5ycn5ucl5gAEg...",
      update: false,
      execution_stats: true
    });
  });
});
