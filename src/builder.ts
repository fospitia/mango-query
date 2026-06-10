import { Selector, MangoQuery, Sort, SortDirection, FieldValue, ConditionOperators } from "./types.js";

export type SelectorSource = Selector | MangoQueryBuilder;

function getSelector(source: SelectorSource): Selector {
  return source instanceof MangoQueryBuilder ? source.build().selector : source;
}

export class MangoQueryBuilder {
  private query: MangoQuery = {
    selector: {}
  };

  constructor() {}

  /**
   * Add a condition to the selector.
   * Supports:
   * - where("name", "Juan") - Implicit equality
   * - where("age", { $gte: 18 }) - Explicit operator object
   * - where("age", "$gte", 18) - Fluent operator assignment
   */
  where(field: string, value: FieldValue): this;
  where(field: string, operator: keyof ConditionOperators, value: any): this;
  where(field: string, operatorOrValue: any, value?: any): this {
    if (value !== undefined) {
      const op = operatorOrValue as keyof ConditionOperators;
      const existing = this.query.selector[field];

      if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
        this.query.selector[field] = {
          ...existing,
          [op]: value
        };
      } else {
        this.query.selector[field] = {
          [op]: value
        };
      }
    } else {
      this.query.selector[field] = operatorOrValue;
    }
    return this;
  }

  /**
   * Logical AND: Matches if all selectors match.
   */
  and(...sources: SelectorSource[]): this {
    if (!this.query.selector.$and) {
      this.query.selector.$and = [];
    }
    this.query.selector.$and.push(...sources.map(getSelector));
    return this;
  }

  /**
   * Logical OR: Matches if any of the selectors match.
   */
  or(...sources: SelectorSource[]): this {
    if (!this.query.selector.$or) {
      this.query.selector.$or = [];
    }
    this.query.selector.$or.push(...sources.map(getSelector));
    return this;
  }

  /**
   * Logical NOR: Matches if none of the selectors match.
   */
  nor(...sources: SelectorSource[]): this {
    if (!this.query.selector.$nor) {
      this.query.selector.$nor = [];
    }
    this.query.selector.$nor.push(...sources.map(getSelector));
    return this;
  }

  /**
   * Logical NOT: Matches if the given selector does not match.
   */
  not(source: SelectorSource): this {
    this.query.selector.$not = getSelector(source);
    return this;
  }

  /**
   * Perform a text search using a search or nouveau index.
   */
  text(query: string): this {
    this.query.selector.$text = query;
    return this;
  }

  /**
   * Restrict output fields to this list.
   */
  fields(fields: string[]): this {
    this.query.fields = fields;
    return this;
  }

  /**
   * Specify fields and direction to sort by.
   * Supports:
   * - sort("year") - Sort by year ascending (default)
   * - sort("year", "desc") - Sort by year descending
   * - sort(["year", { "title": "desc" }]) - Set the entire sort array directly
   */
  sort(field: string, direction?: SortDirection): this;
  sort(fields: Sort): this;
  sort(fieldOrFields: string | Sort, direction?: SortDirection): this {
    if (Array.isArray(fieldOrFields)) {
      this.query.sort = fieldOrFields;
    } else {
      if (!this.query.sort) {
        this.query.sort = [];
      }
      if (direction) {
        this.query.sort.push({ [fieldOrFields]: direction });
      } else {
        this.query.sort.push(fieldOrFields);
      }
    }
    return this;
  }

  /**
   * Limit number of documents returned.
   */
  limit(limit: number): this {
    this.query.limit = limit;
    return this;
  }

  /**
   * Skip the first N documents.
   */
  skip(skip: number): this {
    this.query.skip = skip;
    return this;
  }

  /**
   * Force using a specific index.
   */
  useIndex(index: string | [string, string]): this {
    this.query.use_index = index;
    return this;
  }

  /**
   * Tell if it is allowed to fall back to another valid index when the specified
   * index cannot be used.
   */
  allowFallback(allow: boolean): this {
    this.query.allow_fallback = allow;
    return this;
  }

  /**
   * Whether to include conflict information in documents.
   */
  conflicts(include: boolean): this {
    this.query.conflicts = include;
    return this;
  }

  /**
   * Read quorum needed for the result.
   */
  r(quorum: number): this {
    this.query.r = quorum;
    return this;
  }

  /**
   * CouchDB bookmark for pagination.
   */
  bookmark(bookmark: string): this {
    this.query.bookmark = bookmark;
    return this;
  }

  /**
   * Whether to update the index before query execution.
   */
  update(update: boolean): this {
    this.query.update = update;
    return this;
  }

  /**
   * Whether to return view results from a stable set of shards.
   */
  stable(stable: boolean): this {
    this.query.stable = stable;
    return this;
  }

  /**
   * Return execution stats along with the query result.
   */
  executionStats(stats: boolean): this {
    this.query.execution_stats = stats;
    return this;
  }

  /**
   * Builds and returns the MangoQuery object.
   */
  build(): MangoQuery {
    // Return a clone to avoid unexpected side effects if mutated later
    return JSON.parse(JSON.stringify(this.query)) as MangoQuery;
  }
}
