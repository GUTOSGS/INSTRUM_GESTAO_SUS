import { eq, and, asc, inArray } from "drizzle-orm";
import { db } from "./db";
import {
  directives,
  objectives,
  accounts,
  permissions,
  entries,
  auditLog,
  goalTemplates,
  goalResults,
  type Directive,
  type Objective,
  type Account,
  type Permission,
  type Entry,
  type UpsertEntry,
  type GoalTemplate,
  type GoalResult,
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
  getGoalTemplatesByObjective(objectiveId: number, year: number): Promise<GoalTemplate[]>;
  getGoalResultsByObjective(objectiveId: number, year: number): Promise<GoalResult[]>;
  upsertGoalResult(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    resultValue: string,
    accountId: number
  ): Promise<GoalResult>;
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

  async getGoalTemplatesByObjective(objectiveId: number, year: number) {
    return db
      .select()
      .from(goalTemplates)
      .where(
        and(
          eq(goalTemplates.objectiveId, objectiveId),
          eq(goalTemplates.year, year)
        )
      )
      .orderBy(asc(goalTemplates.orderNum));
  }

  async getGoalResultsByObjective(objectiveId: number, year: number) {
    const templates = await this.getGoalTemplatesByObjective(objectiveId, year);
    if (templates.length === 0) return [];

    const templateIds = templates.map((t) => t.id);
    return db
      .select()
      .from(goalResults)
      .where(
        and(
          inArray(goalResults.goalTemplateId, templateIds),
          eq(goalResults.year, year)
        )
      );
  }

  async upsertGoalResult(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    resultValue: string,
    accountId: number
  ) {
    const existing = await db
      .select()
      .from(goalResults)
      .where(
        and(
          eq(goalResults.goalTemplateId, goalTemplateId),
          eq(goalResults.year, year),
          eq(goalResults.period, period)
        )
      );

    if (existing.length > 0) {
      const [updated] = await db
        .update(goalResults)
        .set({
          resultValue,
          updatedByAccountId: accountId,
          updatedAt: new Date(),
        })
        .where(eq(goalResults.id, existing[0].id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(goalResults)
      .values({
        goalTemplateId,
        year,
        period,
        resultValue,
        updatedByAccountId: accountId,
        updatedAt: new Date(),
      })
      .returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
