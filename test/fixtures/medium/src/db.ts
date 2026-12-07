export interface Db {
  insert<T>(table: string, row: Partial<T>): Promise<T>;
  update(table: string, id: string, row: Record<string, unknown>): Promise<void>;
  delete(table: string, id: string): Promise<void>;
}
