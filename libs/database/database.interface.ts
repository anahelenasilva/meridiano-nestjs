export type SqlParam =
  | string
  | number
  | boolean
  | Date
  | null
  | undefined
  | string[];
export type SqlParams = SqlParam[];

export interface RunCallbackContext {
  changes?: number;
}

export type RunCallback = (this: RunCallbackContext, err: Error | null) => void;

export interface DatabaseConnection {
  prepare(sql: string): PreparedStatement;
  run(sql: string, params?: SqlParams, callback?: RunCallback): RunResult;
  all<T = unknown>(
    sql: string,
    params?: SqlParams,
    callback?: (err: Error | null, rows?: T[]) => void,
  ): void;
  get<T = unknown>(
    sql: string,
    params?: SqlParams,
    callback?: (err: Error | null, row?: T) => void,
  ): void;
  serialize(callback: () => void): void;
  close(callback?: (err: Error | null) => void): void;
}

export interface PreparedStatement {
  run(params: SqlParams, callback?: RunCallback): RunResult;
  finalize(callback?: (err: Error | null) => void): void;
}

export interface RunResult {
  changes?: number;
}
