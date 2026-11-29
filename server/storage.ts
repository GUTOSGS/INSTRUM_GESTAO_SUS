import { eq, and, asc, desc, inArray, gte, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "./db";
import {
  directives,
  objectives,
  accounts,
  documentLinks,
  permissions,
  entries,
  auditLog,
  goalTemplates,
  goalResults,
  objectiveStatuses,
  type Directive,
  type Objective,
  type Account,
  type DocumentLink,
  type DocumentLinksInput,
  type Permission,
  type Entry,
  type UpsertEntry,
  type GoalTemplate,
  type GoalResult,
  type ObjectiveStatus,
} from "@shared/schema";

export type GoalResultFieldPatch = Partial<Pick<
  GoalResult,
  "resultValue" | "justification" | "actionsDone" | "pendingIssues" | "nextSteps" | "evidence"
>>;

export interface IStorage {
  getDirectivesWithObjectives(cycle?: string): Promise<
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
    objectiveId?: number | null;
    period?: "Q1" | "Q2" | "Q3" | "RAG" | null;
    year?: number | null;
    action: string;
    details?: string;
  }): Promise<void>;
  getObjectiveById(id: number): Promise<Objective | undefined>;
  getGoalTemplatesByObjective(objectiveId: number, year: number): Promise<GoalTemplate[]>;
  getGoalResultsByObjective(objectiveId: number, year: number): Promise<GoalResult[]>;
  getArchivedGoalHistory(year?: number): Promise<Array<{
    template: GoalTemplate;
    results: GoalResult[];
    objective: Objective;
    directive: Directive;
  }>>;
  upsertGoalResult(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    resultValue: string,
    accountId: number
  ): Promise<GoalResult>;
  upsertGoalResultFields(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    fields: GoalResultFieldPatch,
    accountId: number
  ): Promise<GoalResult>;
  getObjectiveStatus(objectiveId: number, year: number): Promise<ObjectiveStatus | undefined>;
  upsertObjectiveStatus(
    objectiveId: number,
    year: number,
    data: Partial<ObjectiveStatus>
  ): Promise<ObjectiveStatus>;
  getDirectiveForObjective(objectiveId: number): Promise<Directive | undefined>;
  getAllObjectiveStatuses(year: number): Promise<ObjectiveStatus[]>;
  getAllGoalTemplatesForYear(year: number): Promise<GoalTemplate[]>;
  getAllGoalResultsForYear(year: number): Promise<GoalResult[]>;
  getQuarterlyActionReportRows(): Promise<Array<{
    template: GoalTemplate;
    objective: Objective;
    directive: Directive;
    q1: GoalResult | null;
    q2: GoalResult | null;
  }>>;
  updateAccountPassword(accountId: number, passwordHash: string): Promise<void>;
  getAllAccounts(): Promise<Array<{ id: number; username: string; role: string; mustChangePassword: number }>>;
  resetAccountPassword(accountId: number, passwordHash: string): Promise<void>;
  getDocumentLinks(): Promise<Pick<DocumentLink, "pmsUrl" | "pas2026Url">>;
  upsertDocumentLinks(data: DocumentLinksInput): Promise<DocumentLink>;
}

export class DatabaseStorage implements IStorage {
  async getDirectivesWithObjectives(cycle?: string) {
    const allDirectives = cycle
      ? await db.select().from(directives).where(eq(directives.cycle, cycle))
      : await db.select().from(directives).where(eq(directives.cycle, "RDQA_2025"));
    const directiveIds = allDirectives.map((directive) => directive.id);
    const allObjectives = directiveIds.length
      ? await db.select().from(objectives).where(inArray(objectives.directiveId, directiveIds)).orderBy(asc(objectives.orderNum))
      : [];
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
    objectiveId?: number | null;
    period?: "Q1" | "Q2" | "Q3" | "RAG" | null;
    year?: number | null;
    action: string;
    details?: string;
  }) {
    await db.insert(auditLog).values({
      accountId: log.accountId,
      objectiveId: log.objectiveId ?? null,
      period: log.period ?? null,
      year: log.year ?? null,
      action: log.action,
      details: log.details,
    });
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
          eq(goalTemplates.year, year),
          gte(goalTemplates.orderNum, 0)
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

  async getArchivedGoalHistory(year?: number) {
    const templates = await db
      .select()
      .from(goalTemplates)
      .where(
        year === undefined
          ? undefined
          : year === 2025 || year === 2026
            ? eq(goalTemplates.year, year)
            : and(eq(goalTemplates.year, year), lt(goalTemplates.orderNum, 0))
      )
      .orderBy(desc(goalTemplates.archivedAt), asc(goalTemplates.year), asc(goalTemplates.id));

    if (templates.length === 0) return [];

    const objectiveIds = Array.from(new Set(templates.map((template) => template.objectiveId)));
    const objectiveRows = await db
      .select()
      .from(objectives)
      .where(inArray(objectives.id, objectiveIds));
    const directiveIds = Array.from(new Set(objectiveRows.map((objective) => objective.directiveId)));
    const directiveRows = directiveIds.length
      ? await db.select().from(directives).where(inArray(directives.id, directiveIds))
      : [];
    const results = await db
      .select()
      .from(goalResults)
      .where(
        year === undefined
          ? inArray(goalResults.goalTemplateId, templates.map((template) => template.id))
          : and(
              inArray(goalResults.goalTemplateId, templates.map((template) => template.id)),
              eq(goalResults.year, year)
            )
      );

    return templates.flatMap((template) => {
      const objective = objectiveRows.find((item) => item.id === template.objectiveId);
      const directive = objective
        ? directiveRows.find((item) => item.id === objective.directiveId)
        : undefined;
      const templateResults = results.filter(
        (result) =>
          result.goalTemplateId === template.id &&
          result.resultValue.trim().length > 0
      );
      const belongsToHistoricalCycle = directive?.cycle === "RDQA_2025";
      const belongsToRecovered2026 = template.year === 2026;
      const isArchived = template.orderNum < 0;
      if (
        !objective ||
        !directive ||
        (!belongsToHistoricalCycle && !belongsToRecovered2026 && !isArchived) ||
        templateResults.length === 0
      ) return [];
      return [{
        template,
        results: templateResults,
        objective,
        directive,
      }];
    });
  }

  async upsertGoalResult(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    resultValue: string,
    accountId: number
  ) {
    return this.upsertGoalResultFields(goalTemplateId, year, period, { resultValue }, accountId);
  }

  async upsertGoalResultFields(
    goalTemplateId: number,
    year: number,
    period: "Q1" | "Q2" | "Q3" | "RAG",
    fields: GoalResultFieldPatch,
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
          ...fields,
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
        resultValue: "",
        ...fields,
        updatedByAccountId: accountId,
        updatedAt: new Date(),
      })
      .returning();
    return created;
  }

  async getObjectiveStatus(objectiveId: number, year: number) {
    const [status] = await db
      .select()
      .from(objectiveStatuses)
      .where(
        and(
          eq(objectiveStatuses.objectiveId, objectiveId),
          eq(objectiveStatuses.year, year)
        )
      );
    return status;
  }

  async upsertObjectiveStatus(
    objectiveId: number,
    year: number,
    data: Partial<ObjectiveStatus>
  ) {
    const existing = await this.getObjectiveStatus(objectiveId, year);

    if (existing) {
      const [updated] = await db
        .update(objectiveStatuses)
        .set(data)
        .where(eq(objectiveStatuses.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(objectiveStatuses)
      .values({
        objectiveId,
        year,
        ...data,
      })
      .returning();
    return created;
  }

  async getDirectiveForObjective(objectiveId: number) {
    const obj = await this.getObjectiveById(objectiveId);
    if (!obj) return undefined;
    const [dir] = await db
      .select()
      .from(directives)
      .where(eq(directives.id, obj.directiveId));
    return dir;
  }

  async getAllObjectiveStatuses(year: number) {
    return db
      .select()
      .from(objectiveStatuses)
      .where(eq(objectiveStatuses.year, year));
  }

  async getAllGoalTemplatesForYear(year: number) {
    return db
      .select()
      .from(goalTemplates)
      .where(and(eq(goalTemplates.year, year), gte(goalTemplates.orderNum, 0)))
      .orderBy(asc(goalTemplates.objectiveId), asc(goalTemplates.orderNum));
  }

  async getAllGoalResultsForYear(year: number) {
    return db
      .select()
      .from(goalResults)
      .where(eq(goalResults.year, year));
  }

  async getQuarterlyActionReportRows() {
    const q1 = alias(goalResults, "quarter_q1");
    const q2 = alias(goalResults, "quarter_q2");
    return db.select({
      template: goalTemplates,
      objective: objectives,
      directive: directives,
      q1,
      q2,
    })
      .from(goalTemplates)
      .innerJoin(objectives, eq(objectives.id, goalTemplates.objectiveId))
      .innerJoin(directives, eq(directives.id, objectives.directiveId))
      .leftJoin(q1, and(
        eq(q1.goalTemplateId, goalTemplates.id),
        eq(q1.year, goalTemplates.year),
        eq(q1.period, "Q1")
      ))
      .leftJoin(q2, and(
        eq(q2.goalTemplateId, goalTemplates.id),
        eq(q2.year, goalTemplates.year),
        eq(q2.period, "Q2")
      ))
      .where(and(
        inArray(goalTemplates.year, [2026, 2027]),
        or(
          gte(goalTemplates.orderNum, 0),
          and(
            lt(goalTemplates.orderNum, 0),
            or(
              sql`btrim(${q1.resultValue}) <> ''`,
              sql`btrim(${q2.resultValue}) <> ''`
            )
          )
        )
      ))
      .orderBy(
        asc(goalTemplates.year), asc(directives.name),
        asc(objectives.code), asc(goalTemplates.orderNum), asc(goalTemplates.id)
      );
  }

  async updateAccountPassword(accountId: number, passwordHash: string) {
    await db
      .update(accounts)
      .set({
        passwordHash,
        mustChangePassword: 0,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, accountId));
  }

  async getAllAccounts() {
    return db
      .select({
        id: accounts.id,
        username: accounts.username,
        role: accounts.role,
        mustChangePassword: accounts.mustChangePassword,
      })
      .from(accounts)
      .orderBy(asc(accounts.username));
  }

  async resetAccountPassword(accountId: number, passwordHash: string) {
    await db
      .update(accounts)
      .set({
        passwordHash,
        mustChangePassword: 1,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, accountId));
  }

  async getDocumentLinks() {
    const [links] = await db.select().from(documentLinks).limit(1);
    return links
      ? { pmsUrl: links.pmsUrl, pas2026Url: links.pas2026Url }
      : { pmsUrl: "", pas2026Url: "" };
  }

  async upsertDocumentLinks(data: DocumentLinksInput) {
    const [existing] = await db.select().from(documentLinks).limit(1);
    if (existing) {
      const [updated] = await db
        .update(documentLinks)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(documentLinks.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(documentLinks)
      .values({ ...data, updatedAt: new Date() })
      .returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
