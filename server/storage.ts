import { eq, and, asc } from "drizzle-orm";
import { db } from "./db";
import {
  directives,
  objectives,
  accounts,
  permissions,
  entries,
  auditLog,
  type Directive,
  type Objective,
  type Account,
  type Permission,
  type Entry,
  type UpsertEntry,
} from "@shared/schema";

export interface IStorage {
  getDirectivesWithObjectives(): Promise<
    (Directive & { objectives: Objective[] })[]
  >;
  getAccountByUsername(username: string): Promise<Account | undefined>;
  getAccountById(id: number): Promise<Account | undefined>;
  getPermissionsByAccountId(accountId: number): Promise<Permission[]>;
  getEntriesByObjective(
    objectiveId: number,
    year: number
  ): Promise<Entry[]>;
  upsertEntry(
    objectiveId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    data: UpsertEntry,
    updatedBy: string
  ): Promise<Entry>;
  createAuditLog(log: {
    accountId: number;
    objectiveId: number;
    period: "Q1" | "Q2" | "Q3" | "RAG";
    year: number;
    action: string;
    details?: string;
  }): Promise<void>;
  getObjectiveById(id: number): Promise<Objective | undefined>;
}

export class DatabaseStorage implements IStorage {
  async getDirectivesWithObjectives() {
    const allDirectives = await db.select().from(directives);
    const allObjectives = await db.select().from(objectives).orderBy(asc(objectives.orderNum));
    return allDirectives.map((d) => ({
      ...d,
      objectives: allObjectives.filter((o) => o.directiveId === d.id),
    }));
  }

  async getAccountByUsername(username: string) {
    const [account] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.username, username));
    return account;
  }

  async getAccountById(id: number) {
    const [account] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.id, id));
    return account;
  }

  async getPermissionsByAccountId(accountId: number) {
    return db
      .select()
      .from(permissions)
      .where(eq(permissions.accountId, accountId));
  }

  async getEntriesByObjective(objectiveId: number, year: number) {
    return db
      .select()
      .from(entries)
      .where(
        and(eq(entries.objectiveId, objectiveId), eq(entries.year, year))
      );
  }

  async upsertEntry(
    objectiveId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    data: UpsertEntry,
    updatedBy: string
  ) {
    const existing = await db
      .select()
      .from(entries)
      .where(
        and(
          eq(entries.objectiveId, objectiveId),
          eq(entries.year, year),
          eq(entries.period, period)
        )
      );

    if (existing.length > 0) {
      const [updated] = await db
        .update(entries)
        .set({
          ...data,
          updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(entries.id, existing[0].id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(entries)
      .values({
        objectiveId,
        year,
        period,
        ...data,
        updatedBy,
        updatedAt: new Date(),
      })
      .returning();
    return created;
  }

  async createAuditLog(log: {
    accountId: number;
    objectiveId: number;
    period: "Q1" | "Q2" | "Q3" | "RAG";
    year: number;
    action: string;
    details?: string;
  }) {
    await db.insert(auditLog).values(log);
  }

  async getObjectiveById(id: number) {
    const [objective] = await db
      .select()
      .from(objectives)
      .where(eq(objectives.id, id));
    return objective;
  }
}

export const storage = new DatabaseStorage();
