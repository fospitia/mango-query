import { Buffer } from "buffer";
import { Selector, MangoQuery, Sort } from "./types.js";

export interface InMemoryFilterOptions {
  data: any[];
  query: MangoQuery;
  pk: string | string[];
  limit?: number;
  bookmark?: string;
}

export interface InMemoryFilterResult<T = any> {
  docs: T[];
  bookmark?: string;
}

function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!keysB.includes(key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}

function getValueByPath(obj: any, path: string): any {
  if (obj === null || obj === undefined) return undefined;
  const parts = path.split(".");
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

function setValueByPath(obj: any, path: string, value: any): void {
  const parts = path.split(".");
  let current = obj;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (i === parts.length - 1) {
      current[part] = value;
    } else {
      if (current[part] === undefined || typeof current[part] !== "object") {
        current[part] = {};
      }
      current = current[part];
    }
  }
}

function isOperatorObject(obj: any): boolean {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return false;
  }
  const keys = Object.keys(obj);
  return keys.length > 0 && keys.every(k => k.startsWith("$"));
}

function evalOperator(fieldValue: any, opKey: string, opValue: any): boolean {
  switch (opKey) {
    case "$eq":
      return deepEqual(fieldValue, opValue);
    case "$ne":
      return !deepEqual(fieldValue, opValue);
    case "$gt":
      return fieldValue > opValue;
    case "$gte":
      return fieldValue >= opValue;
    case "$lt":
      return fieldValue < opValue;
    case "$lte":
      return fieldValue <= opValue;
    case "$exists":
      return (fieldValue !== undefined) === opValue;
    case "$type": {
      const type = opValue;
      if (type === "null") return fieldValue === null;
      if (type === "boolean") return typeof fieldValue === "boolean";
      if (type === "number") return typeof fieldValue === "number";
      if (type === "string") return typeof fieldValue === "string";
      if (type === "array") return Array.isArray(fieldValue);
      if (type === "object") {
        return fieldValue !== null && typeof fieldValue === "object" && !Array.isArray(fieldValue);
      }
      return false;
    }
    case "$in":
      if (Array.isArray(opValue)) {
        if (Array.isArray(fieldValue)) {
          return fieldValue.some(fv => opValue.some(ov => deepEqual(ov, fv)));
        }
        return opValue.some(v => deepEqual(v, fieldValue));
      }
      return false;
    case "$nin":
      if (Array.isArray(opValue)) {
        if (Array.isArray(fieldValue)) {
          return !fieldValue.some(fv => opValue.some(ov => deepEqual(ov, fv)));
        }
        return !opValue.some(v => deepEqual(v, fieldValue));
      }
      return false;
    case "$size":
      return Array.isArray(fieldValue) && fieldValue.length === opValue;
    case "$mod":
      return Array.isArray(opValue) && opValue.length === 2 && Number.isInteger(fieldValue) && (fieldValue % opValue[0] === opValue[1]);
    case "$regex":
      return typeof fieldValue === "string" && new RegExp(opValue).test(fieldValue);
    case "$beginsWith":
      return typeof fieldValue === "string" && fieldValue.startsWith(opValue);
    default:
      return false;
  }
}

function matchesField(item: any, path: string, constraint: any): boolean {
  if (constraint !== null && typeof constraint === "object" && !Array.isArray(constraint) && !isOperatorObject(constraint)) {
    for (const key of Object.keys(constraint)) {
      if (!matchesField(item, `${path}.${key}`, constraint[key])) {
        return false;
      }
    }
    return true;
  }

  const fieldValue = getValueByPath(item, path);

  if (constraint === null || typeof constraint !== "object" || Array.isArray(constraint)) {
    return deepEqual(fieldValue, constraint);
  }

  for (const opKey of Object.keys(constraint)) {
    const opValue = constraint[opKey];
    if (!evalOperator(fieldValue, opKey, opValue)) {
      return false;
    }
  }
  return true;
}

function matchesSelector(item: any, selector: Selector): boolean {
  if (!selector || typeof selector !== "object" || Array.isArray(selector)) {
    return false;
  }
  const keys = Object.keys(selector);
  for (const key of keys) {
    const value = selector[key];
    if (key === "$and") {
      if (!Array.isArray(value) || !value.every(sub => matchesSelector(item, sub))) {
        return false;
      }
    } else if (key === "$or") {
      if (!Array.isArray(value) || !value.some(sub => matchesSelector(item, sub))) {
        return false;
      }
    } else if (key === "$nor") {
      if (!Array.isArray(value) || value.some(sub => matchesSelector(item, sub))) {
        return false;
      }
    } else if (key === "$not") {
      if (matchesSelector(item, value)) {
        return false;
      }
    } else if (key.startsWith("$")) {
      return false;
    } else {
      if (!matchesField(item, key, value)) {
        return false;
      }
    }
  }
  return true;
}

function matchesPk(item: any, bookmarkPk: Record<string, any>, pkConfig: string | string[]): boolean {
  const pkFields = Array.isArray(pkConfig) ? pkConfig : [pkConfig];
  return pkFields.every(field => {
    return deepEqual(getValueByPath(item, field), bookmarkPk[field]);
  });
}

function getPkValue(item: any, pkConfig: string | string[]): Record<string, any> {
  const pkFields = Array.isArray(pkConfig) ? pkConfig : [pkConfig];
  const result: Record<string, any> = {};
  for (const field of pkFields) {
    result[field] = getValueByPath(item, field);
  }
  return result;
}

function sortItems(items: any[], sortRules: Sort): any[] {
  return [...items].sort((a, b) => {
    for (const rule of sortRules) {
      let field: string;
      let direction: "asc" | "desc" = "asc";

      if (typeof rule === "string") {
        field = rule;
      } else {
        const keys = Object.keys(rule);
        if (keys.length > 0 && keys[0]) {
          field = keys[0];
          direction = rule[keys[0]] || "asc";
        } else {
          continue;
        }
      }

      const valA = getValueByPath(a, field);
      const valB = getValueByPath(b, field);

      if (valA === valB) continue;

      if (valA === undefined || valA === null) return direction === "asc" ? -1 : 1;
      if (valB === undefined || valB === null) return direction === "asc" ? 1 : -1;

      if (valA < valB) return direction === "asc" ? -1 : 1;
      if (valA > valB) return direction === "asc" ? 1 : -1;
    }
    return 0;
  });
}

function projectFields(item: any, fields: string[]): any {
  const projected: Record<string, any> = {};
  for (const field of fields) {
    const value = getValueByPath(item, field);
    if (value !== undefined) {
      setValueByPath(projected, field, value);
    }
  }
  return projected;
}

export class InMemoryFilter {
  /**
   * Evaluates if a single item matches the given Mango Selector.
   */
  static matches(item: any, query: MangoQuery | Selector): boolean {
    const selector = (query as any).selector || query;
    return matchesSelector(item, selector);
  }

  /**
   * Filters an array of items with a Mango query, returning the items
   * and a pagination bookmark if the limit is reached before ending evaluation.
   * Applies sorting and field projection from the query settings.
   */
  static filter<T = any>(options: InMemoryFilterOptions): InMemoryFilterResult<T> {
    const { data, query, pk, limit = 25, bookmark } = options;
    const selector = query.selector;
    const hasSort = query.sort && query.sort.length > 0;

    let finalDocs: any[] = [];
    let nextBookmark: string | undefined;

    if (hasSort) {
      // 1. Filter the entire dataset
      const allMatched = data.filter(item => matchesSelector(item, selector));

      // 2. Sort the entire matching dataset
      const sortedMatched = sortItems(allMatched, query.sort!);

      // 3. Find starting index based on bookmark in the sorted matched dataset
      let startIndex = 0;
      if (bookmark) {
        const decodedPk = JSON.parse(Buffer.from(bookmark, "base64").toString("utf-8"));
        const foundIndex = sortedMatched.findIndex(item => matchesPk(item, decodedPk, pk));
        if (foundIndex !== -1) {
          startIndex = foundIndex + 1;
        }
      }

      // 4. Slice up to limit
      finalDocs = sortedMatched.slice(startIndex, startIndex + limit);

      // 5. Generate bookmark using the last item in finalDocs if there's more remaining
      const reachedLimit = finalDocs.length === limit;
      const hasMore = (startIndex + finalDocs.length) < sortedMatched.length;
      if (reachedLimit && hasMore && finalDocs.length > 0) {
        const lastItem = finalDocs[finalDocs.length - 1]!;
        const pkObj = getPkValue(lastItem, pk);
        nextBookmark = Buffer.from(JSON.stringify(pkObj)).toString("base64");
      }
    } else {
      // Optimized early-break filtering when sorting is not requested
      let startIndex = 0;
      if (bookmark) {
        const decodedPk = JSON.parse(Buffer.from(bookmark, "base64").toString("utf-8"));
        const foundIndex = data.findIndex(item => matchesPk(item, decodedPk, pk));
        if (foundIndex !== -1) {
          startIndex = foundIndex + 1;
        }
      }

      let lastEvaluatedIndex = startIndex - 1;
      for (let i = startIndex; i < data.length; i++) {
        const item = data[i]!;
        lastEvaluatedIndex = i;

        if (matchesSelector(item, selector)) {
          finalDocs.push(item);
        }

        if (finalDocs.length === limit) {
          break;
        }
      }

      const reachedLimit = finalDocs.length === limit;
      const hasMore = lastEvaluatedIndex < data.length - 1;
      if (reachedLimit && hasMore && lastEvaluatedIndex >= 0) {
        const pkObj = getPkValue(data[lastEvaluatedIndex], pk);
        nextBookmark = Buffer.from(JSON.stringify(pkObj)).toString("base64");
      }
    }

    // Apply projection of fields if defined
    const projectedDocs = query.fields
      ? finalDocs.map(doc => projectFields(doc, query.fields!))
      : finalDocs;

    const result: InMemoryFilterResult<T> = {
      docs: projectedDocs as T[]
    };

    if (nextBookmark !== undefined) {
      result.bookmark = nextBookmark;
    }

    return result;
  }
}
