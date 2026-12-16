export interface Migration {
  id: number;
  name: string;
  sql: string;
  /** Runs under the same IMMEDIATE write lock as `sql`, before it. */
  preflight?: () => void;
}
