import { expect, test, describe } from "vitest";
import { DynamoDBCompiler } from "./dynamodb.js";

describe("DynamoDBCompiler", () => {
  const compiler = new DynamoDBCompiler();

  test("should translate simple equality condition", () => {
    const result = compiler.compile({ name: "Juan", status: "active" });

    expect(result.FilterExpression).toBe("#attr_name = :val_0 AND #attr_status = :val_1");
    expect(result.ExpressionAttributeNames).toEqual({
      "#attr_name": "name",
      "#attr_status": "status"
    });
    expect(result.ExpressionAttributeValues).toEqual({
      ":val_0": "Juan",
      ":val_1": "active"
    });
  });

  test("should translate explicit comparison operators on single field", () => {
    const result = compiler.compile({ age: { $gte: 18, $lte: 65 } });

    expect(result.FilterExpression).toBe("#attr_age >= :val_0 AND #attr_age <= :val_1");
    expect(result.ExpressionAttributeNames).toEqual({
      "#attr_age": "age"
    });
    expect(result.ExpressionAttributeValues).toEqual({
      ":val_0": 18,
      ":val_1": 65
    });
  });

  test("should translate nested properties with dot notation and nested objects", () => {
    const resultDot = compiler.compile({ "imdb.rating": 8 });
    expect(resultDot.FilterExpression).toBe("#attr_imdb.#attr_rating = :val_0");
    expect(resultDot.ExpressionAttributeNames).toEqual({
      "#attr_imdb": "imdb",
      "#attr_rating": "rating"
    });

    const resultObj = compiler.compile({ imdb: { rating: 8 } });
    expect(resultObj.FilterExpression).toBe("#attr_imdb.#attr_rating = :val_0");
  });

  test("should translate logical combinations ($and, $or, $nor, $not)", () => {
    const query = {
      $or: [
        { name: "Juan" },
        { status: { $ne: "archived" } }
      ]
    };
    const result = compiler.compile(query);

    expect(result.FilterExpression).toBe("(#attr_name = :val_0 OR #attr_status <> :val_1)");
    expect(result.ExpressionAttributeNames).toEqual({
      "#attr_name": "name",
      "#attr_status": "status"
    });
    expect(result.ExpressionAttributeValues).toEqual({
      ":val_0": "Juan",
      ":val_1": "archived"
    });
  });

  test("should translate special DynamoDB function operators ($exists, $beginsWith, $type)", () => {
    const resultExists = compiler.compile({ role: { $exists: true } });
    expect(resultExists.FilterExpression).toBe("attribute_exists(#attr_role)");

    const resultNotExists = compiler.compile({ role: { $exists: false } });
    expect(resultNotExists.FilterExpression).toBe("attribute_not_exists(#attr_role)");

    const resultBegins = compiler.compile({ email: { $beginsWith: "admin@" } });
    expect(resultBegins.FilterExpression).toBe("begins_with(#attr_email, :val_0)");
    expect(resultBegins.ExpressionAttributeValues).toEqual({ ":val_0": "admin@" });

    const resultType = compiler.compile({ count: { $type: "number" } });
    expect(resultType.FilterExpression).toBe("attribute_type(#attr_count, :val_0)");
    expect(resultType.ExpressionAttributeValues).toEqual({ ":val_0": "N" });
  });

  test("should translate array operators ($in, $nin)", () => {
    const resultIn = compiler.compile({ status: { $in: ["active", "pending"] } });
    expect(resultIn.FilterExpression).toBe("#attr_status IN (:val_0, :val_1)");
    expect(resultIn.ExpressionAttributeValues).toEqual({
      ":val_0": "active",
      ":val_1": "pending"
    });

    const resultNin = compiler.compile({ status: { $nin: ["deleted"] } });
    expect(resultNin.FilterExpression).toBe("NOT (#attr_status IN (:val_0))");
  });
});
