import type { Db } from "../db.js";

export interface Task {
  id: string;
  title: string;
  assigneeId: string | null;
  column: "todo" | "doing" | "done";
}

export async function createTask(db: Db, title: string): Promise<Task> {
  return db.insert<Task>("tasks", { title, assigneeId: null, column: "todo" });
}

export async function assignTask(db: Db, id: string, assigneeId: string): Promise<void> {
  await db.update("tasks", id, { assigneeId });
}

export async function deleteTask(db: Db, id: string): Promise<void> {
  await db.delete("tasks", id);
}
