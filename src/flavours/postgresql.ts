import { FlavourCompiler } from "./types.js";
import { Selector, MangoQuery } from "../types.js";

export interface PostgresColumnConfig {
  table: string;
  column: string;
}

export interface PostgresJoinConfig {
  table: string;      // The table being joined (e.g. "orders")
  joinTable: string;  // The table it joins on (e.g. "users")
  on: string;         // The JOIN ON condition (e.g. "users.id = orders.user_id")
  type?: "INNER" | "LEFT" | "RIGHT" | "FULL";
}

export interface PostgreSQLConfig {
  /** Map from selector path (e.g. "name", "orderTotal") to table and column name */
  columnMappings?: Record<string, PostgresColumnConfig>;
  /** Optional join specifications */
  joins?: PostgresJoinConfig[];
  /** Starting index for parameter placeholders ($1, $2, etc.). Defaults to 1 */
  placeholderStartIndex?: number;
}

export interface PostgreSQLFilterOutput {
  whereClause: string;
  values: any[];
  joins: string[];
}

interface PostgresCompilationContext {
  columnMappings: Record<string, PostgresColumnConfig>;
  referencedTables: Set<string>;
  values: any[];
  placeholderIndex: number;
}

function isOperatorObject(obj: any): boolean {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return false;
  }
  const keys = Object.keys(obj);
  return keys.length > 0 && keys.every(k => k.startsWith("$"));
}

function resolveSqlField(fieldPath: string, context: PostgresCompilationContext): string {
  const parts = fieldPath.split(".");
  const firstPart = parts[0];

  if (firstPart && context.columnMappings[firstPart]) {
    const mapping = context.columnMappings[firstPart];
    context.referencedTables.add(mapping.table);

    if (parts.length > 1) {
      // Build PostgreSQL JSON/JSONB extraction paths
      let pathExpr = `${mapping.table}.${mapping.column}`;
      const jsonParts = parts.slice(1);
      for (let i = 0; i < jsonParts.length; i++) {
        const p = jsonParts[i];
        const isLast = i === jsonParts.length - 1;
        const op = isLast ? "->>" : "->";
        pathExpr = `${pathExpr}${op}'${p}'`;
      }
      return pathExpr;
    } else {
      return `${mapping.table}.${mapping.column}`;
    }
  }

  return fieldPath;
}

function getPlaceholder(value: any, context: PostgresCompilationContext): string {
  context.values.push(value);
  return `$${context.placeholderIndex++}`;
}

export class PostgreSQLCompiler implements FlavourCompiler<PostgreSQLFilterOutput, PostgreSQLConfig> {
  compile(query: MangoQuery | Selector, config?: PostgreSQLConfig): PostgreSQLFilterOutput {
    const selector = (query as any).selector || query;
    const context: PostgresCompilationContext = {
      columnMappings: config?.columnMappings || {},
      referencedTables: new Set(),
      values: [],
      placeholderIndex: config?.placeholderStartIndex ?? 1
    };

    const whereClause = this.compileSelector(selector, context);

    // Build join statements dynamically based on referenced tables
    const joinStrings: string[] = [];
    if (config?.joins) {
      for (const join of config.joins) {
        if (context.referencedTables.has(join.table)) {
          const joinType = join.type || "LEFT";
          joinStrings.push(`${joinType} JOIN ${join.table} ON ${join.on}`);
        }
      }
    }

    return {
      whereClause,
      values: context.values,
      joins: joinStrings
    };
  }

  private compileSelector(selector: Selector, context: PostgresCompilationContext): string {
    const keys = Object.keys(selector);
    if (keys.length === 0) {
      return "";
    }

    const expressions: string[] = [];

    for (const key of keys) {
      const value = selector[key];

      if (key === "$and") {
        const subExprs = (value as Selector[]).map(s => this.compileSelector(s, context)).filter(Boolean);
        if (subExprs.length > 0) {
          expressions.push(`(${subExprs.join(" AND ")})`);
        }
      } else if (key === "$or") {
        const subExprs = (value as Selector[]).map(s => this.compileSelector(s, context)).filter(Boolean);
        if (subExprs.length > 0) {
          expressions.push(`(${subExprs.join(" OR ")})`);
        }
      } else if (key === "$nor") {
        const subExprs = (value as Selector[]).map(s => this.compileSelector(s, context)).filter(Boolean);
        if (subExprs.length > 0) {
          expressions.push(`(NOT (${subExprs.join(" OR ")}))`);
        }
      } else if (key === "$not") {
        const subExpr = this.compileSelector(value, context);
        if (subExpr) {
          expressions.push(`(NOT (${subExpr}))`);
        }
      } else if (key.startsWith("$")) {
        throw new Error(`PostgreSQL compiler: Operator '${key}' is not supported at the root of a selector.`);
      } else {
        expressions.push(this.compileFieldCondition(key, value, context));
      }
    }

    return expressions.join(" AND ");
  }

  private compileFieldCondition(field: string, value: any, context: PostgresCompilationContext): string {
    if (value !== null && typeof value === "object" && !Array.isArray(value) && !isOperatorObject(value)) {
      const expressions: string[] = [];
      for (const key of Object.keys(value)) {
        expressions.push(this.compileFieldCondition(`${field}.${key}`, value[key], context));
      }
      return expressions.join(" AND ");
    }

    const columnExpr = resolveSqlField(field, context);

    if (value === null) {
      return `${columnExpr} IS NULL`;
    }

    if (typeof value !== "object" || Array.isArray(value)) {
      const placeholder = getPlaceholder(value, context);
      return `${columnExpr} = ${placeholder}`;
    }

    const opKeys = Object.keys(value);
    const opExpressions: string[] = [];

    for (const opKey of opKeys) {
      const opValue = value[opKey];

      switch (opKey) {
        case "$eq": {
          if (opValue === null) {
            opExpressions.push(`${columnExpr} IS NULL`);
          } else {
            const placeholder = getPlaceholder(opValue, context);
            opExpressions.push(`${columnExpr} = ${placeholder}`);
          }
          break;
        }
        case "$ne": {
          if (opValue === null) {
            opExpressions.push(`${columnExpr} IS NOT NULL`);
          } else {
            const placeholder = getPlaceholder(opValue, context);
            opExpressions.push(`${columnExpr} <> ${placeholder}`);
          }
          break;
        }
        case "$gt": {
          const placeholder = getPlaceholder(opValue, context);
          opExpressions.push(`${columnExpr} > ${placeholder}`);
          break;
        }
        case "$gte": {
          const placeholder = getPlaceholder(opValue, context);
          opExpressions.push(`${columnExpr} >= ${placeholder}`);
          break;
        }
        case "$lt": {
          const placeholder = getPlaceholder(opValue, context);
          opExpressions.push(`${columnExpr} < ${placeholder}`);
          break;
        }
        case "$lte": {
          const placeholder = getPlaceholder(opValue, context);
          opExpressions.push(`${columnExpr} <= ${placeholder}`);
          break;
        }
        case "$exists": {
          if (opValue === true) {
            opExpressions.push(`${columnExpr} IS NOT NULL`);
          } else {
            opExpressions.push(`${columnExpr} IS NULL`);
          }
          break;
        }
        case "$beginsWith": {
          const placeholder = getPlaceholder(`${opValue}%`, context);
          opExpressions.push(`${columnExpr} LIKE ${placeholder}`);
          break;
        }
        case "$regex": {
          const placeholder = getPlaceholder(opValue, context);
          opExpressions.push(`${columnExpr} ~ ${placeholder}`);
          break;
        }
        case "$in": {
          if (!Array.isArray(opValue)) {
            throw new Error("PostgreSQL compiler: $in operator requires an array value.");
          }
          if (opValue.length === 0) {
            opExpressions.push("FALSE");
          } else {
            const placeholders = opValue.map(v => getPlaceholder(v, context));
            opExpressions.push(`${columnExpr} IN (${placeholders.join(", ")})`);
          }
          break;
        }
        case "$nin": {
          if (!Array.isArray(opValue)) {
            throw new Error("PostgreSQL compiler: $nin operator requires an array value.");
          }
          if (opValue.length === 0) {
            opExpressions.push("TRUE");
          } else {
            const placeholders = opValue.map(v => getPlaceholder(v, context));
            opExpressions.push(`${columnExpr} NOT IN (${placeholders.join(", ")})`);
          }
          break;
        }
        case "$mod": {
          if (!Array.isArray(opValue) || opValue.length !== 2) {
            throw new Error("PostgreSQL compiler: $mod operator requires an array of [divisor, remainder].");
          }
          const divPlaceholder = getPlaceholder(opValue[0], context);
          const remPlaceholder = getPlaceholder(opValue[1], context);
          opExpressions.push(`CAST(${columnExpr} AS INTEGER) % ${divPlaceholder} = ${remPlaceholder}`);
          break;
        }
        default:
          throw new Error(`PostgreSQL compiler: Operator '${opKey}' is not supported for field conditions.`);
      }
    }

    return opExpressions.join(" AND ");
  }
}
