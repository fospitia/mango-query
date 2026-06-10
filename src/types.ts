export type PrimitiveValue = string | number | boolean | null;

export type ConditionOperators = {
  $lt?: any;
  $lte?: any;
  $eq?: any;
  $ne?: any;
  $gte?: any;
  $gt?: any;
  $exists?: boolean;
  $type?: "null" | "boolean" | "number" | "string" | "array" | "object";
  $in?: any[];
  $nin?: any[];
  $size?: number;
  $mod?: [number, number];
  $regex?: string;
  $beginsWith?: string;
};

export type FieldValue = PrimitiveValue | ConditionOperators | { [key: string]: FieldValue };

export type CombinationOperators = {
  $and?: Selector[];
  $or?: Selector[];
  $not?: Selector;
  $nor?: Selector[];
  $all?: any[];
  $elemMatch?: Selector;
  $allMatch?: Selector;
  $keyMapMatch?: Selector;
  $text?: string;
};

// Represents a Mango Selector object
export type Selector = CombinationOperators & {
  [field: string]: FieldValue | any;
};

export type SortDirection = "asc" | "desc";

export type SortField = {
  [field: string]: SortDirection;
};

export type Sort = Array<string | SortField>;

export interface MangoQuery {
  selector: Selector;
  fields?: string[];
  sort?: Sort;
  limit?: number;
  skip?: number;
  use_index?: string | [string, string];
  allow_fallback?: boolean;
  conflicts?: boolean;
  r?: number;
  bookmark?: string;
  update?: boolean;
  stable?: boolean;
  execution_stats?: boolean;
}

