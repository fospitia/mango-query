import { MangoQuery, Selector } from "../types.js";

export interface FlavourCompiler<TOutput, TConfig = any> {
  compile(query: MangoQuery | Selector, config?: TConfig): TOutput;
}
