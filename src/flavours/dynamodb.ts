import { FlavourCompiler } from "./types.js";
import { Selector, MangoQuery } from "../types.js";

export interface DynamoDBFilterOutput {
  FilterExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, any>;
}

export interface DynamoDBConfig {
  // Option to add custom configuration if needed
}

interface CompilationContext {
  attributeNames: Record<string, string>;
  attributeValues: Record<string, any>;
  valueCounter: number;
}

function isOperatorObject(obj: any): boolean {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return false;
  }
  const keys = Object.keys(obj);
  return keys.length > 0 && keys.every(k => k.startsWith("$"));
}

function getAttributeNamePlaceholder(path: string, context: CompilationContext): string {
  const parts = path.split(".");
  const placeholders = parts.map(part => {
    const cleanPart = part.replace(/[^a-zA-Z0-9_]/g, "");
    const placeholder = `#attr_${cleanPart}`;
    context.attributeNames[placeholder] = part;
    return placeholder;
  });
  return placeholders.join(".");
}

function getValuePlaceholder(value: any, context: CompilationContext): string {
  const name = `:val_${context.valueCounter++}`;
  context.attributeValues[name] = value;
  return name;
}

export class DynamoDBCompiler implements FlavourCompiler<DynamoDBFilterOutput, DynamoDBConfig> {
  compile(query: MangoQuery | Selector, _config?: DynamoDBConfig): DynamoDBFilterOutput {
    const selector = (query as any).selector || query;
    const context: CompilationContext = {
      attributeNames: {},
      attributeValues: {},
      valueCounter: 0
    };

    const filterExpression = this.compileSelector(selector, context);

    return {
      FilterExpression: filterExpression,
      ExpressionAttributeNames: context.attributeNames,
      ExpressionAttributeValues: context.attributeValues
    };
  }

  private compileSelector(selector: Selector, context: CompilationContext): string {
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
        throw new Error(`DynamoDB compiler: Operator '${key}' is not supported at the root of a selector.`);
      } else {
        expressions.push(this.compileFieldCondition(key, value, context));
      }
    }

    return expressions.join(" AND ");
  }

  private compileFieldCondition(field: string, value: any, context: CompilationContext): string {
    if (value !== null && typeof value === "object" && !Array.isArray(value) && !isOperatorObject(value)) {
      const expressions: string[] = [];
      for (const key of Object.keys(value)) {
        expressions.push(this.compileFieldCondition(`${field}.${key}`, value[key], context));
      }
      return expressions.join(" AND ");
    }

    const attrPath = getAttributeNamePlaceholder(field, context);

    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      const valPlaceholder = getValuePlaceholder(value, context);
      return `${attrPath} = ${valPlaceholder}`;
    }

    const opKeys = Object.keys(value);
    const opExpressions: string[] = [];

    for (const opKey of opKeys) {
      const opValue = value[opKey];

      switch (opKey) {
        case "$eq": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} = ${valPlaceholder}`);
          break;
        }
        case "$ne": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} <> ${valPlaceholder}`);
          break;
        }
        case "$gt": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} > ${valPlaceholder}`);
          break;
        }
        case "$gte": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} >= ${valPlaceholder}`);
          break;
        }
        case "$lt": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} < ${valPlaceholder}`);
          break;
        }
        case "$lte": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`${attrPath} <= ${valPlaceholder}`);
          break;
        }
        case "$exists": {
          if (opValue === true) {
            opExpressions.push(`attribute_exists(${attrPath})`);
          } else {
            opExpressions.push(`attribute_not_exists(${attrPath})`);
          }
          break;
        }
        case "$beginsWith": {
          const valPlaceholder = getValuePlaceholder(opValue, context);
          opExpressions.push(`begins_with(${attrPath}, ${valPlaceholder})`);
          break;
        }
        case "$type": {
          const typeMap: Record<string, string> = {
            string: "S",
            number: "N",
            boolean: "BOOL",
            null: "NULL",
            array: "L",
            object: "M"
          };
          const dynamoType = typeMap[opValue];
          if (!dynamoType) {
            throw new Error(`DynamoDB compiler: Unsupported $type value '${opValue}'.`);
          }
          const valPlaceholder = getValuePlaceholder(dynamoType, context);
          opExpressions.push(`attribute_type(${attrPath}, ${valPlaceholder})`);
          break;
        }
        case "$in": {
          if (!Array.isArray(opValue)) {
            throw new Error("DynamoDB compiler: $in operator requires an array value.");
          }
          if (opValue.length === 0) {
            opExpressions.push(`size(${attrPath}) < 0`);
          } else {
            const valPlaceholders = opValue.map(v => getValuePlaceholder(v, context));
            opExpressions.push(`${attrPath} IN (${valPlaceholders.join(", ")})`);
          }
          break;
        }
        case "$nin": {
          if (!Array.isArray(opValue)) {
            throw new Error("DynamoDB compiler: $nin operator requires an array value.");
          }
          if (opValue.length === 0) {
            opExpressions.push("attribute_exists(attrPath)");
          } else {
            const valPlaceholders = opValue.map(v => getValuePlaceholder(v, context));
            opExpressions.push(`NOT (${attrPath} IN (${valPlaceholders.join(", ")}))`);
          }
          break;
        }
        default:
          throw new Error(`DynamoDB compiler: Operator '${opKey}' is not supported for field conditions.`);
      }
    }

    return opExpressions.join(" AND ");
  }
}
