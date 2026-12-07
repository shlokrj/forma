import { hash, verify } from "argon2";
import type { Db } from "../db.js";

/** Sessions are kept server-side, in the sessions table. */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const MAX_LOGIN_RETRIES = 5;

export interface Session {
  id: string;
  userId: string;
  expiresAt: Date;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function createSession(db: Db, userId: string, password: string, stored: string) {
  if (!(await verify(stored, password))) return null;
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  return db.insert<Session>("sessions", { userId, expiresAt });
}

export async function revokeSession(db: Db, id: string): Promise<void> {
  await db.delete("sessions", id);
}
