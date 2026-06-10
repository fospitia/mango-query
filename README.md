# Mango Query

A TypeScript implementation of the CouchDB Mango Query specification using the Builder pattern.

This library serves as:
- A query filter serializer for use in REST and GraphQL APIs.
- A query translation layer between Mango queries and other database schemas (e.g. Mango -> SQL, Mango -> DynamoDB).
- An in-memory query filter for data collections.

---

## Installation

Install via `pnpm`:

```bash
pnpm add mango-query
```

---

## Usage Example

### Basic Selector & Options
```typescript
import { MangoQueryBuilder } from "mango-query";

const query = new MangoQueryBuilder()
  .where("status", "active")
  .where("age", "$gte", 18)
  .where("age", "$lte", 65)
  .fields(["_id", "name", "age"])
  .sort("age", "desc")
  .limit(10)
  .skip(0)
  .build();

console.log(JSON.stringify(query, null, 2));
```

**Output:**
```json
{
  "selector": {
    "status": "active",
    "age": {
      "$gte": 18,
      "$lte": 65
    }
  },
  "fields": [
    "_id",
    "name",
    "age"
  ],
  "sort": [
    {
      "age": "desc"
    }
  ],
  "limit": 10,
  "skip": 0
}
```

### Nesting & Logical Combinators
```typescript
import { MangoQueryBuilder } from "mango-query";

const query = new MangoQueryBuilder()
  .where("year", 1977)
  .or(
    new MangoQueryBuilder().where("director", "George Lucas"),
    new MangoQueryBuilder().where("director", "Steven Spielberg")
  )
  .build();
```

**Output:**
```json
{
  "selector": {
    "year": 1977,
    "$or": [
      {
        "director": "George Lucas"
      },
      {
        "director": "Steven Spielberg"
      }
    ]
  }
}
```

---

## Database Flavours (Query Compilation)

Translate your queries into database-specific filter formats.

### 1. DynamoDB Flavour
Compiles queries to AWS SDK-compliant expressions. Attribute names and values are automatically assigned safe placeholders to prevent collisions with reserved DynamoDB keywords. Nested paths (e.g., `imdb.rating`) translate correctly.

```typescript
import { MangoQueryBuilder, DynamoDBCompiler } from "mango-query";

const query = new MangoQueryBuilder()
  .where("status", "active")
  .where("imdb.rating", "$gte", 8)
  .build();

const compiler = new DynamoDBCompiler();
const result = compiler.compile(query);

console.log(result);
/* Output:
{
  FilterExpression: "#attr_status = :val_0 AND #attr_imdb.#attr_rating >= :val_1",
  ExpressionAttributeNames: {
    "#attr_status": "status",
    "#attr_imdb": "imdb",
    "#attr_rating": "rating"
  },
  ExpressionAttributeValues: {
    ":val_0": "active",
    ":val_1": 8
  }
}
*/
```

### 2. PostgreSQL Flavour
Compiles queries to parameterized `whereClause` strings, parameterized arrays, and dynamic `JOIN` statements. Dot notation paths translate to JSONB query extractors (e.g., `column->>'field'`) automatically.

```typescript
import { MangoQueryBuilder, PostgreSQLCompiler } from "mango-query";

const query = new MangoQueryBuilder()
  .where("name", "Juan")
  .where("orderTotal", "$gt", 100)
  .build();

const compiler = new PostgreSQLCompiler();
const result = compiler.compile(query, {
  columnMappings: {
    name: { table: "users", column: "first_name" },
    orderTotal: { table: "orders", column: "total" }
  },
  joins: [
    { table: "orders", joinTable: "users", on: "users.id = orders.user_id", type: "INNER" }
  ]
});

console.log(result);
/* Output:
{
  whereClause: "users.first_name = $1 AND orders.total > $2",
  values: ["Juan", 100],
  joins: ["INNER JOIN orders ON users.id = orders.user_id"]
}
*/
```

---

## In-Memory Collection Filtering

Filter, sort, and project local arrays of items using a strictly typed `MangoQuery` with pagination bookmarks and limit boundaries.

```typescript
import { InMemoryFilter } from "mango-query";

const data = [
  { id: "1", name: "Juan", status: "active", age: 30 },
  { id: "2", name: "Pedro", status: "pending", age: 40 },
  { id: "3", name: "Diego", status: "active", age: 25 },
  { id: "4", name: "Lucas", status: "active", age: 35 }
];

const query = {
  selector: { status: "active" },
  sort: [{ age: "asc" }],
  fields: ["id", "name", "age"]
};

// Page 1: Filter active users with a limit of 2, sorted by age ascending
const page1 = InMemoryFilter.filter({
  data,
  query,
  pk: "id",
  limit: 2
});

console.log(page1);
/* Output:
{
  docs: [
    { id: "3", name: "Diego", age: 25 },
    { id: "1", name: "Juan", age: 30 }
  ],
  bookmark: "eyJpZCI6IjEifQ=="  // base64 encoded last evaluated PK {"id":"1"}
}
*/

// Page 2: Resume filtering from index directly after "1" in the sorted list
const page2 = InMemoryFilter.filter({
  data,
  query,
  pk: "id",
  limit: 2,
  bookmark: page1.bookmark
});

console.log(page2);
/* Output:
{
  docs: [
    { id: "4", name: "Lucas", age: 35 }
  ]
  // bookmark is undefined because we reached the end of the array
}
*/
```

---

## API Reference

### Selector Options
- `.where(field, value)`: Add field condition (e.g. `{ name: "Juan" }` implicit equality).
- `.where(field, operator, value)`: Add field condition operator (e.g. `.where("age", "$gte", 18)`).
- `.and(...selectors)`: Combine selectors using logical `$and`.
- `.or(...selectors)`: Combine selectors using logical `$or`.
- `.nor(...selectors)`: Combine selectors using logical `$nor`.
- `.not(selector)`: Invert condition using logical `$not`.
- `.text(query)`: Add full text search index expression.

### Query Parameters
- `.fields(fieldsArray)`: Fields to include in final documents.
- `.sort(field, direction?)` / `.sort(sortArray)`: Sort results by one or more fields.
- `.limit(limitNumber)`: Limit the result set size.
- `.skip(skipNumber)`: Skip the first N documents.
- `.useIndex(indexDesignDocOrTuple)`: Hint CouchDB to use a specific index.
- `.allowFallback(boolean)`: Controls index selection fallback.
- `.conflicts(boolean)`: Include document conflict information.
- `.r(quorum)`: Set replica read quorum.
- `.bookmark(string)`: Pagination resume token.
- `.update(boolean)`: Force updating index before execution.
- `.stable(boolean)`: Return results from a stable set of shards.
- `.executionStats(boolean)`: Include execution statistics in response metadata.

---

## Supported Operators

| Operator | Description | Supported Types |
| --- | --- | --- |
| `$eq` | Equal to | String, Number, Boolean, Null |
| `$ne` | Not equal to | String, Number, Boolean, Null |
| `$gt` | Greater than | Number, String |
| `$gte` | Greater than or equal to | Number, String |
| `$lt` | Less than | Number, String |
| `$lte` | Less than or equal to | Number, String |
| `$in` | Exists in array | Array |
| `$nin` | Does not exist in array | Array |
| `$exists` | Check field existence | Boolean |
| `$type` | Check field JSON type | String (`"null"`, `"boolean"`, `"number"`, `"string"`, `"array"`, `"object"`) |
| `$size` | Array size matching | Integer |
| `$mod` | Divisor & remainder matching | `[Divisor, Remainder]` |
| `$regex` | PCRE matching | String |
| `$beginsWith` | Prefix case-sensitive matching | String |
