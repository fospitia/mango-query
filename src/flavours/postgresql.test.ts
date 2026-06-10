import { expect, test, describe } from "vitest";
import { PostgreSQLCompiler, PostgreSQLConfig } from "./postgresql.js";

describe("PostgreSQLCompiler", () => {
  const compiler = new PostgreSQLCompiler();

  test("should translate simple equality without config", () => {
    const result = compiler.compile({ name: "Juan", status: "active" });

    expect(result.whereClause).toBe("name = $1 AND status = $2");
    expect(result.values).toEqual(["Juan", "active"]);
    expect(result.joins).toEqual([]);
  });

  test("should translate column mappings", () => {
    const config: PostgreSQLConfig = {
      columnMappings: {
        name: { table: "users", column: "first_name" },
        status: { table: "users", column: "user_status" }
      }
    };

    const result = compiler.compile({ name: "Juan", status: "active" }, config);

    expect(result.whereClause).toBe("users.first_name = $1 AND users.user_status = $2");
    expect(result.values).toEqual(["Juan", "active"]);
    expect(result.joins).toEqual([]); // No joins requested or mapped
  });

  test("should generate JOIN statements dynamically when tables are referenced", () => {
    const config: PostgreSQLConfig = {
      columnMappings: {
        name: { table: "users", column: "first_name" },
        total: { table: "orders", column: "order_total" }
      },
      joins: [
        { table: "orders", joinTable: "users", on: "users.id = orders.user_id", type: "INNER" }
      ]
    };

    // Case 1: Only primary table column is used (no joins)
    const resultNoJoin = compiler.compile({ name: "Juan" }, config);
    expect(resultNoJoin.joins).toEqual([]);

    // Case 2: Joined table is used (join statement must be added)
    const resultWithJoin = compiler.compile({ name: "Juan", total: { $gt: 100 } }, config);
    expect(resultWithJoin.whereClause).toBe("users.first_name = $1 AND orders.order_total > $2");
    expect(resultWithJoin.values).toEqual(["Juan", 100]);
    expect(resultWithJoin.joins).toEqual(["INNER JOIN orders ON users.id = orders.user_id"]);
  });

  test("should support dot-notation path translation to PostgreSQL JSONB operators", () => {
    const config: PostgreSQLConfig = {
      columnMappings: {
        imdb: { table: "movies", column: "imdb_metadata" }
      }
    };

    const resultDot = compiler.compile({ "imdb.rating": 8 }, config);
    expect(resultDot.whereClause).toBe("movies.imdb_metadata->>'rating' = $1");
    expect(resultDot.values).toEqual([8]);

    const resultNested = compiler.compile({ imdb: { rating: { $gte: 8.5 } } }, config);
    expect(resultNested.whereClause).toBe("movies.imdb_metadata->>'rating' >= $1");
    expect(resultNested.values).toEqual([8.5]);
  });

  test("should translate null checks properly to IS NULL / IS NOT NULL", () => {
    const resultNull = compiler.compile({ deletedAt: null });
    expect(resultNull.whereClause).toBe("deletedAt IS NULL");
    expect(resultNull.values).toEqual([]);

    const resultEqNull = compiler.compile({ deletedAt: { $eq: null } });
    expect(resultEqNull.whereClause).toBe("deletedAt IS NULL");

    const resultNeNull = compiler.compile({ deletedAt: { $ne: null } });
    expect(resultNeNull.whereClause).toBe("deletedAt IS NOT NULL");
  });

  test("should translate specialized operators ($beginsWith, $regex, $mod)", () => {
    const resultBegins = compiler.compile({ email: { $beginsWith: "admin" } });
    expect(resultBegins.whereClause).toBe("email LIKE $1");
    expect(resultBegins.values).toEqual(["admin%"]);

    const resultRegex = compiler.compile({ name: { $regex: "^J" } });
    expect(resultRegex.whereClause).toBe("name ~ $1");
    expect(resultRegex.values).toEqual(["^J"]);

    const resultMod = compiler.compile({ age: { $mod: [5, 2] } });
    expect(resultMod.whereClause).toBe("CAST(age AS INTEGER) % $1 = $2");
    expect(resultMod.values).toEqual([5, 2]);
  });
});
