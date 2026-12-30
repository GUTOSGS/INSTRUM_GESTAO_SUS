import { db, withDatabaseAdvisoryLock } from "./db";
import { endSessions } from "./security";
import { directives, objectives, accounts, permissions, goalTemplates, goalResults, auditLog, pasYears, documentLinks, planCycleFor } from "@shared/schema";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import { eq, and, desc, inArray, isNull, sql } from "drizzle-orm";
import { readFileSync, existsSync, readdirSync } from "fs";
import path from "path";

const TAXONOMY = [
  {
    name: "ATENÇÃO BÁSICA",
    slug: "atencao-basica",
    objectives: [
      { code: "OBJ1", name: "APS MUNICIPAL", slug: "atencao-basica__aps-municipal", order: 1 },
      { code: "OBJ2", name: "SAÚDE BUCAL", slug: "atencao-basica__saude-bucal", order: 2 },
      { code: "OBJ3", name: "PICS", slug: "atencao-basica__pics", order: 3 },
    ],
  },
  {
    name: "MÉDIA E ALTA COMPLEXIDADE",
    slug: "media-alta-complexidade",
    objectives: [
      { code: "OBJ1", name: "SAÚDE MENTAL", slug: "media-alta-complexidade__saude-mental", order: 1 },
      { code: "OBJ2", name: "ATENDIMENTOS DE SAÚDE MENTAL", slug: "media-alta-complexidade__atendimentos-saude-mental", order: 2 },
      { code: "OBJ3", name: "QUALIFICAÇÃO DA SAÚDE MENTAL", slug: "media-alta-complexidade__qualificacao-saude-mental", order: 3 },
      { code: "OBJ4", name: "ATENDIMENTO ESPECIALIZADO", slug: "media-alta-complexidade__atendimento-especializado", order: 4 },
      { code: "OBJ5", name: "REGULAÇÃO, CONTROLE, AUDITORIA", slug: "media-alta-complexidade__regulacao-controle-auditoria", order: 5 },
      { code: "OBJ6", name: "FISIOTERAPIA", slug: "media-alta-complexidade__fisioterapia", order: 6 },
      { code: "OBJ7", name: "UPA", slug: "media-alta-complexidade__upa", order: 7 },
      { code: "OBJ8", name: "HOSPITAL BOM PASTOR", slug: "media-alta-complexidade__hospital-bom-pastor", order: 8 },
    ],
  },
  {
    name: "ASSISTÊNCIA FARMACÊUTICA",
    slug: "assistencia-farmaceutica",
    objectives: [
      { code: "OBJ1", name: "QUALIFICAÇÃO DA FARMÁCIA", slug: "assistencia-farmaceutica__qualificacao-farmacia", order: 1 },
    ],
  },
  {
    name: "VIGILÂNCIA EM SAÚDE",
    slug: "vigilancia-saude",
    objectives: [
      { code: "OBJ1", name: "VIGILÂNCIA EM SAÚDE/ EPIDEMIOLÓGICA/ SITUAÇÃO DE SAÚDE", slug: "vigilancia-saude__vigilancia-epidemiologica", order: 1 },
      { code: "OBJ2", name: "VIGILÂNCIA AMBIENTAL", slug: "vigilancia-saude__vigilancia-ambiental", order: 2 },
      { code: "OBJ3", name: "SAÚDE DO TRABALHADOR", slug: "vigilancia-saude__saude-trabalhador", order: 3 },
      { code: "OBJ4", name: "ZOONOSES", slug: "vigilancia-saude__zoonoses", order: 4 },
      { code: "OBJ5", name: "VIGILÂNCIA SANITÁRIA", slug: "vigilancia-saude__vigilancia-sanitaria", order: 5 },
    ],
  },
  {
    name: "ADMINISTRAÇÃO GERAL",
    slug: "administracao-geral",
    objectives: [
      { code: "OBJ1", name: "QUALIFICAÇÃO DO PLANEJAMENTO", slug: "administracao-geral__qualificacao-planejamento", order: 1 },
    ],
  },
];

interface PermissionMapping {
  username: string;
  directiveSlug: string;
  objectiveCodes: string[];
  pasTargets?: Array<{
    directiveSlug: string;
    objectiveCodes: string[];
  }>;
}

const ACCOUNTS: PermissionMapping[] = [
  { username: "semus_ab13", directiveSlug: "atencao-basica", objectiveCodes: ["OBJ1", "OBJ3"] },
  { username: "semus_ab2", directiveSlug: "atencao-basica", objectiveCodes: ["OBJ2"] },
  {
    username: "semus_mac123",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ1", "OBJ2", "OBJ3"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ1", "OBJ2", "OBJ3"] }],
  },
  {
    username: "semus_mac4",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ4"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ2"] }],
  },
  {
    username: "semus_mac5",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ5"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ3"] }],
  },
  {
    username: "semus_mac6",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ6"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ4"] }],
  },
  {
    username: "semus_mac7",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ7"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ5"] }],
  },
  {
    username: "semus_mac8",
    directiveSlug: "media-alta-complexidade",
    objectiveCodes: ["OBJ8"],
    pasTargets: [{ directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ6"] }],
  },
  { username: "semus_af1", directiveSlug: "assistencia-farmaceutica", objectiveCodes: ["OBJ1"] },
  { username: "semus_vs124", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ1", "OBJ2", "OBJ4"] },
  { username: "semus_vs3", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ3"] },
  { username: "semus_vs5", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ5"] },
  { username: "semus_adm1", directiveSlug: "administracao-geral", objectiveCodes: ["OBJ1"] },
];

const ADMIN_PASSWORD_MARKER = "ADMIN_PASSWORD_FROM_ENV";

export function selectSafeTemplateMatch<T extends { id: number }>(
  exactMatches: T[],
  resultTemplateIds: Set<number>,
  ambiguousResultTemplateIds: Set<number>
) {
  const eligible = exactMatches.filter(
    (template) => !ambiguousResultTemplateIds.has(template.id)
  );
  const resultMatches = eligible.filter((template) =>
    resultTemplateIds.has(template.id)
  );
  if (resultMatches.length === 1) return resultMatches[0];
  if (resultMatches.length > 1) return undefined;

  const templatesWithoutResults = eligible.filter(
    (template) => !resultTemplateIds.has(template.id)
  );
  // Duplicate result-free rows are safe to collapse onto one template. Pick
  // the newest deterministically so a previous bad sync cannot keep creating
  // another copy on every subsequent run.
  return templatesWithoutResults.length > 0
    ? templatesWithoutResults.reduce((newest, template) =>
        template.id > newest.id ? template : newest
      )
    : undefined;
}

export function getTemplateArchiveState(
  template: Pick<typeof goalTemplates.$inferSelect, "id" | "metaNo" | "archivedAt" | "archivedReason">,
  options: {
    isUsed: boolean;
    hasResult: boolean;
    isAmbiguous: boolean;
    isRetired: boolean;
    archivedAt: Date;
  }
) {
  if (options.isUsed) {
    return { orderNum: -template.id, archivedAt: null, archivedReason: null };
  }
  const archivedReason = options.isRetired
    ? "Meta aposentada: não possui equivalente no PMS."
    : options.isAmbiguous
      ? "Meta sem correspondência inequívoca na sincronização; resultado preservado para revisão."
      : options.hasResult
        ? "Meta substituída na sincronização; resultados históricos preservados."
        : "Meta substituída na sincronização da PAS.";
  return {
    orderNum: -template.id,
    archivedAt: template.archivedAt || options.archivedAt,
    archivedReason: template.archivedReason || archivedReason,
  };
}
export async function seed() {
  return withDatabaseAdvisoryLock("seed-initialization", runSeed);
}

async function runSeed() {
  const existingDirectives = await db.select().from(directives);

  if (existingDirectives.length > 0) {
    console.log("Seed: updating existing data (upsert)...");
    for (const dir of TAXONOMY) {
      const existing = existingDirectives.find((d) => d.slug === dir.slug);
      if (existing) {
        await db
          .update(directives)
          .set({ name: dir.name })
          .where(eq(directives.id, existing.id));

        for (const obj of dir.objectives) {
          const existingObjs = await db
            .select()
            .from(objectives)
            .where(eq(objectives.directiveId, existing.id));
          const existingObj = existingObjs.find((o) => o.code === obj.code);
          if (existingObj) {
            await db
              .update(objectives)
              .set({ name: obj.name, slug: obj.slug, orderNum: obj.order })
              .where(eq(objectives.id, existingObj.id));
          }
        }
      }
    }
    console.log("Seed: upsert complete.");

    const existingAccounts = await db.select().from(accounts);
    if (existingAccounts.length === 0) {
      console.log("Seed: no accounts found, creating accounts...");
      const adminPasswordHash = await unusablePasswordHash();
      await db
        .insert(accounts)
        .values({ username: "semus_admin", passwordHash: adminPasswordHash, role: "ADMIN", mustChangePassword: 1 });

      const allObjectives = await db.select().from(objectives);
      const allDirs = await db.select().from(directives);

      for (const acc of ACCOUNTS) {
        const passwordHash = await unusablePasswordHash();
        const [insertedAccount] = await db
          .insert(accounts)
          .values({ username: acc.username, passwordHash, role: "EDITOR", mustChangePassword: 1 })
          .returning();

        const dir = allDirs.find((d) => d.slug === acc.directiveSlug);
        if (!dir) continue;
        for (const code of acc.objectiveCodes) {
          const obj = allObjectives.find((o) => o.directiveId === dir.id && o.code === code);
          if (obj) {
            await db.insert(permissions).values({ accountId: insertedAccount.id, objectiveId: obj.id });
          }
        }
      }
      console.log("Seed: accounts created.");
    } else {
      const adminExists = existingAccounts.find((a) => a.username === "semus_admin");
      if (!adminExists) {
        console.log("Seed: admin account missing, creating...");
        const passwordHash = await unusablePasswordHash();
        await db
          .insert(accounts)
          .values({ username: "semus_admin", passwordHash, role: "ADMIN", mustChangePassword: 1 });
        console.log("Seed: admin account created.");
      }
    }

    await applyAdminPassword();
    await seedGoalTemplates();
    await seedAllPasYears();
    await seedOfficialDocuments();
    return;
  }

  console.log("Seed: inserting taxonomy...");

  const objectiveMap: Map<string, number> = new Map();

  for (const dir of TAXONOMY) {
    const [inserted] = await db
      .insert(directives)
      .values({ name: dir.name, slug: dir.slug })
      .returning();

    for (const obj of dir.objectives) {
      const [insertedObj] = await db
        .insert(objectives)
        .values({
          directiveId: inserted.id,
          code: obj.code,
          name: obj.name,
          slug: obj.slug,
          orderNum: obj.order,
        })
        .returning();
      objectiveMap.set(`${dir.slug}:${obj.code}`, insertedObj.id);
    }
  }

  console.log("Seed: inserting accounts...");
  const adminPasswordHash = await unusablePasswordHash();
  const [adminAccount] = await db
    .insert(accounts)
    .values({ username: "semus_admin", passwordHash: adminPasswordHash, role: "ADMIN", mustChangePassword: 1 })
    .returning();
  console.log(`Seed: admin account created (id=${adminAccount.id}).`);

  for (const acc of ACCOUNTS) {
    const passwordHash = await unusablePasswordHash();
    const [insertedAccount] = await db
      .insert(accounts)
      .values({ username: acc.username, passwordHash, role: "EDITOR", mustChangePassword: 1 })
      .returning();

    for (const code of acc.objectiveCodes) {
      const objectiveId = objectiveMap.get(`${acc.directiveSlug}:${code}`);
      if (objectiveId) {
        await db.insert(permissions).values({
          accountId: insertedAccount.id,
          objectiveId,
        });
      }
    }
  }

  console.log("Seed: complete.");

  await applyAdminPassword();
  await seedGoalTemplates();
  await seedAllPasYears();
  await seedOfficialDocuments();
}

/** Anos que têm arquivo data/pas_<ano>.json (a PAS original de cada ano). */
export function listPasDataYears(dataDir = path.resolve("data")) {
  if (!existsSync(dataDir)) return [];
  return readdirSync(dataDir)
    .map((name) => /^pas_(\d{4})\.json$/.exec(name)?.[1])
    .filter((year): year is string => Boolean(year))
    .map(Number)
    .sort((a, b) => a - b);
}

/** Lê as metas anuais de uma linha do JSON: target2026, target2027, ... */
export function annualTargetsFromRow(row: Record<string, unknown>) {
  const targets: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    const year = /^target(\d{4})$/.exec(key)?.[1];
    if (year && typeof value === "string" && value.trim()) targets[year] = value.trim();
  }
  return targets;
}

async function seedAllPasYears() {
  const years = listPasDataYears();
  for (const year of years) await seedPas(year);
  await ensurePasYearRegistry(years);
  for (const year of years) await importPasResults(year);
  for (const year of years) await importHospitalReportJustifications(year);
  for (const year of years) await applyPasCorrections(year);
  await removeDigisusEvidence();
}

type ImportedPeriod = {
  result: string;
  justification?: string;
  pendingIssues?: string;
  evidence?: string;
};

/**
 * Carrega uma única vez os resultados oficiais de um ano (RDQAs entregues no
 * DigiSUS) a partir de data/resultados_pas_<ano>.json. Nunca sobrescreve o
 * que já foi digitado no app: só preenche períodos sem resultado e sem
 * justificativa. Uma marca no audit_log impede nova carga nas próximas
 * publicações (se o gestor apagar um valor, ele não volta sozinho).
 */
export async function importPasResults(year: number, dataDir = path.resolve("data")) {
  const file = path.join(dataDir, `resultados_pas_${year}.json`);
  if (!existsSync(file)) return;
  const marker = `IMPORT_RESULTADOS_PAS_${year}_V1`;
  const [done] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(eq(auditLog.action, marker))
    .limit(1);
  if (done) return;

  const source = JSON.parse(readFileSync(file, "utf-8")) as Array<{
    directiveSlug: string;
    objectiveCode: string;
    code: string;
    periods: Partial<Record<"Q1" | "Q2" | "Q3" | "RAG", ImportedPeriod>>;
  }>;
  const cycleDirectives = await db
    .select()
    .from(directives)
    .where(eq(directives.cycle, `PAS_${year}`));
  const cycleObjectives = cycleDirectives.length
    ? await db
        .select()
        .from(objectives)
        .where(inArray(objectives.directiveId, cycleDirectives.map((d) => d.id)))
    : [];
  const templates = cycleObjectives.length
    ? await db
        .select()
        .from(goalTemplates)
        .where(
          and(
            eq(goalTemplates.year, year),
            isNull(goalTemplates.archivedAt),
            inArray(goalTemplates.objectiveId, cycleObjectives.map((o) => o.id))
          )
        )
    : [];
  const existing = templates.length
    ? await db
        .select()
        .from(goalResults)
        .where(
          and(
            eq(goalResults.year, year),
            inArray(goalResults.goalTemplateId, templates.map((t) => t.id))
          )
        )
    : [];

  let written = 0;
  let kept = 0;
  const missing: string[] = [];
  for (const item of source) {
    const directive = cycleDirectives.find((d) => d.slug === `pas-${year}-${item.directiveSlug}`);
    const objective = directive
      ? cycleObjectives.find((o) => o.directiveId === directive.id && o.code === item.objectiveCode)
      : undefined;
    const matches = objective
      ? templates.filter((t) => t.objectiveId === objective.id && t.metaNo === item.code)
      : [];
    if (matches.length !== 1) {
      missing.push(item.code);
      continue;
    }
    const template = matches[0];
    for (const [period, data] of Object.entries(item.periods) as Array<[
      "Q1" | "Q2" | "Q3" | "RAG",
      ImportedPeriod,
    ]>) {
      const current = existing.find((r) => r.goalTemplateId === template.id && r.period === period);
      if (current && (current.resultValue.trim() || current.justification.trim())) {
        kept++;
        continue;
      }
      const values = {
        resultValue: data.result,
        justification: data.justification || "",
        pendingIssues: data.pendingIssues || "",
        evidence: data.evidence || "",
        updatedAt: new Date(),
      };
      if (current) {
        await db.update(goalResults).set(values).where(eq(goalResults.id, current.id));
      } else {
        await db.insert(goalResults).values({ goalTemplateId: template.id, year, period, ...values });
      }
      written++;
    }
  }
  if (missing.length) {
    console.warn(`Import PAS ${year}: metas não encontradas no app: ${missing.join(", ")}.`);
  }
  await db.insert(auditLog).values({
    accountId: null,
    year,
    action: marker,
    details: `Resultados oficiais (DigiSUS) carregados: ${written} gravados, ${kept} já preenchidos no app e mantidos, ${missing.length} metas não encontradas.`,
  });
  console.log(`Import PAS ${year}: ${written} resultados gravados, ${kept} mantidos.`);
}

/**
 * Retira, uma única vez, a referência ao relatório do DigiSUS que a primeira
 * carga gravou no campo "Evidências / links" dos RDQAs de 2026. Só apaga quando
 * o campo é exatamente esse texto: o que a equipe escreveu fica como está, assim
 * como os resultados, o autor e a data do preenchimento.
 */
export async function removeDigisusEvidence() {
  const marker = "REMOVE_EVIDENCIA_DIGISUS_2026_V1";
  const [done] = await db.select({ id: auditLog.id }).from(auditLog)
    .where(eq(auditLog.action, marker)).limit(1);
  if (done) return;
  await db.transaction(async (tx) => {
    const cleared = await tx.update(goalResults).set({ evidence: "" }).where(and(
      eq(goalResults.year, 2026),
      sql`btrim(${goalResults.evidence}) ~ ${"^DigiSUS RDQA [12]/2026, quadro 7[.]1 [(]PAS[)](, p[.] [0-9]+)?[.]$"}`,
    )).returning({ id: goalResults.id });
    await tx.insert(auditLog).values({
      accountId: null,
      year: 2026,
      action: marker,
      details: `Referência ao DigiSUS retirada do campo Evidências / links em ${cleared.length} resultados.`,
    });
    console.log(`Evidências do DigiSUS: ${cleared.length} retiradas.`);
  });
}

/**
 * Leva ao app, uma única vez, as justificativas tiradas do relatório de metas
 * do Hospital Bom Pastor ao Conselho (data/justificativas_hbp_pas_<ano>.json).
 * Nunca sobrescreve texto da equipe: grava só onde a justificativa do período
 * está vazia ou ainda é a que veio da carga oficial do DigiSUS (nesse caso o
 * relatório entra depois dela). Resultados não são alterados.
 */
export async function importHospitalReportJustifications(year: number, dataDir = path.resolve("data")) {
  const file = path.join(dataDir, `justificativas_hbp_pas_${year}.json`);
  if (!existsSync(file)) return;
  const marker = `IMPORT_JUSTIFICATIVAS_HBP_PAS_${year}_V1`;
  const [done] = await db.select({ id: auditLog.id }).from(auditLog)
    .where(eq(auditLog.action, marker)).limit(1);
  if (done) return;

  const source = JSON.parse(readFileSync(file, "utf-8")) as {
    items: Array<{ directiveSlug: string; objectiveCode: string; code: string; period: "Q1" | "Q2" | "Q3" | "RAG"; text: string }>;
  };
  const officialFile = path.join(dataDir, `resultados_pas_${year}.json`);
  const official = existsSync(officialFile)
    ? (JSON.parse(readFileSync(officialFile, "utf-8")) as Array<{
        code: string;
        periods: Partial<Record<string, ImportedPeriod>>;
      }>)
    : [];
  const cycleDirectives = await db.select().from(directives).where(eq(directives.cycle, `PAS_${year}`));
  const cycleObjectives = cycleDirectives.length
    ? await db.select().from(objectives)
        .where(inArray(objectives.directiveId, cycleDirectives.map((d) => d.id)))
    : [];

  const written: string[] = [];
  const kept: string[] = [];
  const missing: string[] = [];
  for (const item of source.items) {
    const directive = cycleDirectives.find((d) => d.slug === `pas-${year}-${item.directiveSlug}`);
    const objective = directive
      ? cycleObjectives.find((o) => o.directiveId === directive.id && o.code === item.objectiveCode)
      : undefined;
    const matches = objective
      ? await db.select().from(goalTemplates).where(and(
          eq(goalTemplates.year, year),
          eq(goalTemplates.objectiveId, objective.id),
          eq(goalTemplates.metaNo, item.code),
          isNull(goalTemplates.archivedAt),
        ))
      : [];
    if (matches.length !== 1) {
      missing.push(item.code);
      continue;
    }
    const template = matches[0];
    const [current] = await db.select().from(goalResults).where(and(
      eq(goalResults.goalTemplateId, template.id),
      eq(goalResults.year, year),
      eq(goalResults.period, item.period),
    )).limit(1);
    const currentText = current?.justification.trim() || "";
    const officialText = (official.find((o) => o.code === item.code)?.periods[item.period]?.justification || "").trim();
    let next: string | null = null;
    if (!currentText) next = item.text;
    else if (currentText.includes(item.text)) next = null;
    else if (officialText && currentText === officialText) next = `${currentText} | ${item.text}`;
    if (next === null || next.length > 2000) {
      kept.push(item.code);
      continue;
    }
    if (current) {
      await db.update(goalResults).set({ justification: next, updatedAt: new Date() })
        .where(eq(goalResults.id, current.id));
    } else {
      await db.insert(goalResults).values({ goalTemplateId: template.id, year, period: item.period, justification: next });
    }
    written.push(item.code);
  }
  await db.insert(auditLog).values({
    accountId: null,
    year,
    action: marker,
    details: `Justificativas do relatório do Hospital Bom Pastor: gravadas em ${written.join(", ") || "nenhuma"}; mantidas sem mudança (texto da equipe ou relatório já presente) em ${kept.join(", ") || "nenhuma"}; não encontradas ${missing.join(", ") || "nenhuma"}.`,
  });
  console.log(`Justificativas HBP ${year}: ${written.length} gravadas, ${kept.length} mantidas.`);
}

/**
 * Aplica, uma única vez, correções pedidas pela gestão em resultados que já
 * estavam carregados (data/correcoes_pas_<ano>.json). Cada item diz o valor
 * anterior e o novo: a troca só acontece se o app ainda tiver o anterior. Se a
 * equipe já mexeu no período, o texto dela fica e a meta é citada no registro.
 */
export async function applyPasCorrections(year: number, dataDir = path.resolve("data")) {
  const file = path.join(dataDir, `correcoes_pas_${year}.json`);
  if (!existsSync(file)) return;
  const marker = `CORRECOES_PAS_${year}_V1`;
  const [done] = await db.select({ id: auditLog.id }).from(auditLog)
    .where(eq(auditLog.action, marker)).limit(1);
  if (done) return;

  type Values = { result: string; justification: string; pendingIssues?: string };
  const source = JSON.parse(readFileSync(file, "utf-8")) as {
    items: Array<{
      directiveSlug: string; objectiveCode: string; code: string;
      period: "Q1" | "Q2" | "Q3" | "RAG"; from: Values; to: Values;
    }>;
  };
  const changed: string[] = [];
  const kept: string[] = [];
  await db.transaction(async (tx) => {
    for (const item of source.items) {
      const label = `${item.code} ${item.period}`;
      const rows = await tx.select({ result: goalResults }).from(goalResults)
        .innerJoin(goalTemplates, eq(goalResults.goalTemplateId, goalTemplates.id))
        .innerJoin(objectives, eq(goalTemplates.objectiveId, objectives.id))
        .innerJoin(directives, eq(objectives.directiveId, directives.id))
        .where(and(
          eq(directives.cycle, `PAS_${year}`),
          eq(directives.slug, `pas-${year}-${item.directiveSlug}`),
          eq(objectives.code, item.objectiveCode),
          eq(goalTemplates.year, year),
          eq(goalTemplates.metaNo, item.code),
          isNull(goalTemplates.archivedAt),
          eq(goalResults.year, year),
          eq(goalResults.period, item.period),
        ));
      const current = rows.length === 1 ? rows[0].result : undefined;
      const has = (values: Values) => current !== undefined
        && current.resultValue.trim() === values.result
        && current.justification.trim() === values.justification
        && (values.pendingIssues === undefined || current.pendingIssues.trim() === values.pendingIssues);
      if (has(item.to)) continue;
      if (!current || !has(item.from)) {
        kept.push(label);
        continue;
      }
      await tx.update(goalResults)
        .set({
          resultValue: item.to.result,
          justification: item.to.justification,
          ...(item.to.pendingIssues === undefined ? {} : { pendingIssues: item.to.pendingIssues }),
          updatedAt: new Date(),
        })
        .where(eq(goalResults.id, current.id));
      changed.push(label);
    }
    await tx.insert(auditLog).values({
      accountId: null,
      year,
      action: marker,
      details: `Correções da gestão aplicadas em ${changed.join(", ") || "nenhuma"}; mantidas como estavam, porque o app já tinha outro conteúdo, em ${kept.join(", ") || "nenhuma"}.`,
    });
  });
  console.log(`Correções PAS ${year}: ${changed.length} aplicadas, ${kept.length} mantidas.`);
}

/**
 * Garante que cada PAS carregada de arquivo esteja no cadastro de anos, sem
 * mexer nos anos que o administrador criou pelo app. Também traz para o
 * cadastro o link antigo "PAS 2026" e as metas anuais das colunas antigas.
 */
async function ensurePasYearRegistry(dataYears: number[]) {
  const [links] = await db.select().from(documentLinks).limit(1);
  for (const year of dataYears) {
    await db.insert(pasYears)
      .values({ year, planCycle: planCycleFor(year), documentUrl: year === 2026 ? links?.pas2026Url || "" : "" })
      .onConflictDoNothing();
  }
  const registered = await db.select().from(pasYears);
  if (registered.length > 0 && !registered.some((row) => row.isCurrent === 1)) {
    const thisYear = new Date().getFullYear();
    const current = registered.find((row) => row.year === thisYear)
      ?? registered.filter((row) => row.year <= thisYear).sort((a, b) => b.year - a.year)[0]
      ?? registered.sort((a, b) => a.year - b.year)[0];
    await db.update(pasYears).set({ isCurrent: 1 }).where(eq(pasYears.year, current.year));
  }
  await db.execute(sql`
    update goal_templates
    set annual_targets = jsonb_strip_nulls(jsonb_build_object(
      '2026', nullif(btrim(annual_target_2026), ''),
      '2027', nullif(btrim(annual_target_2027), '')
    ))
    where annual_targets = '{}'::jsonb
      and (coalesce(btrim(annual_target_2026), '') <> '' or coalesce(btrim(annual_target_2027), '') <> '')
  `);
}

const OFFICIAL_DOCUMENTS_MARKER = "SEED_OFFICIAL_DOCUMENTS_V1";

/**
 * Preenche, uma única vez, os documentos oficiais que ainda estão sem link com
 * os PDFs do DigiSUS que vão junto com o site (client/public/documentos). Não
 * troca um link que o administrador já tenha colocado.
 */
async function seedOfficialDocuments() {
  const [done] = await db.select({ id: auditLog.id }).from(auditLog)
    .where(eq(auditLog.action, OFFICIAL_DOCUMENTS_MARKER)).limit(1);
  if (done) return;
  const pmsUrl = "/documentos/pms-2026-2029-digisus.pdf";
  const [links] = await db.select().from(documentLinks).limit(1);
  if (!links) await db.insert(documentLinks).values({ pmsUrl });
  else if (!links.pmsUrl) await db.update(documentLinks).set({ pmsUrl }).where(eq(documentLinks.id, links.id));
  await db.update(pasYears).set({ documentUrl: "/documentos/pas-2026-digisus.pdf" })
    .where(and(eq(pasYears.year, 2026), eq(pasYears.documentUrl, "")));
  await db.insert(auditLog).values({ accountId: null, action: OFFICIAL_DOCUMENTS_MARKER });
}

/** Conta criada sem senha conhecida: só entra depois que o administrador definir uma. */
function unusablePasswordHash() {
  return bcrypt.hash(randomUUID(), 10);
}

/**
 * Primeira senha do administrador, ou recuperação se ela for perdida: definir
 * ADMIN_INITIAL_PASSWORD na hospedagem. Cada valor vale uma vez só, para o
 * reinício do site não desfazer a senha que o administrador escolher depois.
 */
async function applyAdminPassword(password = process.env.ADMIN_INITIAL_PASSWORD?.trim()) {
  if (!password) return;
  if (password.length < 12) {
    console.warn("ADMIN_INITIAL_PASSWORD ignorada: use pelo menos 12 caracteres.");
    return;
  }
  const [last] = await db.select({ hash: auditLog.details }).from(auditLog)
    .where(eq(auditLog.action, ADMIN_PASSWORD_MARKER)).orderBy(desc(auditLog.id)).limit(1);
  if (last?.hash && await bcrypt.compare(password, last.hash)) return;
  const passwordHash = await bcrypt.hash(password, 10);
  const [admin] = await db.update(accounts)
    .set({ passwordHash, mustChangePassword: 1, active: 1, updatedAt: new Date() })
    .where(eq(accounts.username, "semus_admin")).returning({ id: accounts.id });
  if (!admin) return;
  await endSessions(admin.id);
  await db.insert(auditLog).values({ accountId: admin.id, action: ADMIN_PASSWORD_MARKER, details: passwordHash });
  console.log("Senha do semus_admin definida por ADMIN_INITIAL_PASSWORD; troca obrigatória no primeiro acesso.");
}

async function seedGoalTemplates() {
  const goalsPath = path.resolve("data/goals_2025.json");
  if (!existsSync(goalsPath)) {
    console.log("Seed goals: goals_2025.json not found, skipping.");
    return;
  }

  const existing = await db.select().from(goalTemplates).limit(1);
  if (existing.length > 0) {
    console.log("Seed goals: goal_templates already populated, skipping.");
    return;
  }

  const goalsData = JSON.parse(readFileSync(goalsPath, "utf-8")) as Array<{
    directive: string;
    objective: string;
    year: number;
    rows: Array<{
      order: number;
      metaNo: string;
      metaDescription: string;
      actions: string;
      monitoringIndicator: string;
      baselineIndicator: string;
      planTarget: string;
      unitOfMeasure: string;
    }>;
  }>;

  const allDirectives = await db.select().from(directives);
  const allObjectives = await db.select().from(objectives);

  let insertedCount = 0;

  for (const section of goalsData) {
    const dir = allDirectives.find((d) => d.name === section.directive);
    if (!dir) {
      console.log(`Seed goals: directive not found: ${section.directive}`);
      continue;
    }

    const obj = allObjectives.find(
      (o) => o.directiveId === dir.id && o.name === section.objective
    );
    if (!obj) {
      console.log(`Seed goals: objective not found: ${section.objective} in ${section.directive}`);
      continue;
    }

    for (const row of section.rows) {
      await db.insert(goalTemplates).values({
        objectiveId: obj.id,
        year: 2025,
        orderNum: row.order,
        metaNo: row.metaNo || null,
        metaDescription: row.metaDescription || "",
        actions: row.actions || "",
        monitoringIndicator: row.monitoringIndicator || "",
        baselineIndicator: row.baselineIndicator || "",
        planTarget: row.planTarget || "",
        unitOfMeasure: row.unitOfMeasure || "",
      });
      insertedCount++;
    }
  }

  console.log(`Seed goals: inserted ${insertedCount} goal templates.`);
}

export async function seedPas(year: number) {
  return withDatabaseAdvisoryLock(`seed-pas-${year}`, () =>
    synchronizePas(year)
  );
}

async function synchronizePas(year: number) {
  const cycle = `PAS_${year}`;
  const pasPath = path.resolve(`data/pas_${year}.json`);
  if (!existsSync(pasPath)) {
    console.log(`Seed PAS: pas_${year}.json not found, skipping.`);
    return;
  }

  const source = JSON.parse(readFileSync(pasPath, "utf-8")) as Array<{
    directive: string;
    directiveSlug: string;
    objectiveCode: string;
    objective: string;
    rows: Array<{
      code: string;
      description: string;
      actions: string;
      indicator: string;
      sector: string;
      baselineValue: string;
      baselineYear: string;
      baselineUnit: string;
      planTarget: string;
      targetUnit: string;
      target2026?: string;
      target2027?: string;
      nature?: string;
      lowerIsBetter?: boolean;
      validationNotes?: Record<string, string>;
      [key: `target${number}`]: unknown;
    }>;
  }>;

  const existingDirectives = await db
    .select()
    .from(directives)
    .where(eq(directives.cycle, cycle));
  const normalized = (value: string | null) => (value || "").replace(/\s+/g, " ").trim();
  const normalizedAction = (value: string | null) =>
    normalized(value).replace(/^\d+\s*[.\-–]\s*/, "");
  const isSameMonitoringRow = (
    template: typeof goalTemplates.$inferSelect,
    row: (typeof source)[number]["rows"][number]
  ) => {
    const rowAction = normalizedAction(row.actions);
    const templateAction = normalizedAction(template.actions);
    return (
      normalized(template.metaDescription) === normalized(row.description) &&
      rowAction === templateAction &&
      normalized(template.monitoringIndicator) === normalized(row.indicator)
    );
  };
  const retiredLegacyCodes = new Set(["2.2.6", "3.5.5", "6.1.8"]);

  // Preflight every existing PAS objective before changing any directive,
  // objective, or template. A result-bearing legacy row that cannot be
  // identified unambiguously aborts the whole synchronization untouched.
  const existingObjectiveIds = existingDirectives.length
    ? await db
        .select()
        .from(objectives)
        .where(
          inArray(
            objectives.directiveId,
            existingDirectives.map((directive) => directive.id)
          )
        )
    : [];
  const preflightFailures: string[] = [];
  const ambiguousResultTemplateIds = new Set<number>();
  for (const section of source) {
    const directive = existingDirectives.find(
      (item) => item.slug === `pas-${year}-${section.directiveSlug}`
    );
    const objective = directive
      ? existingObjectiveIds.find(
          (item) =>
            item.directiveId === directive.id &&
            item.code === section.objectiveCode
        )
      : undefined;
    if (!objective) continue;

    const templates = await db
      .select()
      .from(goalTemplates)
      .where(
        and(
          eq(goalTemplates.objectiveId, objective.id),
          eq(goalTemplates.year, year)
        )
      );
    if (!templates.length) continue;
    const resultTemplateIds = new Set(
      (
        await db
          .select({ goalTemplateId: goalResults.goalTemplateId })
          .from(goalResults)
          .where(
            and(
              inArray(
                goalResults.goalTemplateId,
                templates.map((template) => template.id)
              ),
              eq(goalResults.year, year)
            )
          )
      ).map((result) => result.goalTemplateId)
    );
    const resultTemplateMappings = new Map<number, number[]>();
    for (const template of templates.filter((item) => resultTemplateIds.has(item.id))) {
      let matchingRowIndexes: number[] = [];
      section.rows.forEach((row, rowIndex) => {
        if (isSameMonitoringRow(template, row)) matchingRowIndexes.push(rowIndex);
      });
      // Linhas com o mesmo texto (ex.: 2.2.5 e 2.2.6) se distinguem pelo código.
      if (matchingRowIndexes.length > 1) {
        const sameCode = matchingRowIndexes.filter(
          (rowIndex) => normalized(section.rows[rowIndex].code) === normalized(template.metaNo)
        );
        if (sameCode.length === 1) matchingRowIndexes = sameCode;
      }
      if (matchingRowIndexes.length !== 1) {
        ambiguousResultTemplateIds.add(template.id);
        preflightFailures.push(`${section.objective}: ${template.metaNo ?? "sem código"}`);
      } else {
        const rowIndex = matchingRowIndexes[0];
        const mappedTemplateIds = resultTemplateMappings.get(rowIndex) || [];
        mappedTemplateIds.push(template.id);
        resultTemplateMappings.set(rowIndex, mappedTemplateIds);
      }
    }
    for (const [rowIndex, mappedTemplateIds] of Array.from(
      resultTemplateMappings.entries()
    )) {
      if (mappedTemplateIds.length > 1) {
        mappedTemplateIds.forEach((templateId) =>
          ambiguousResultTemplateIds.add(templateId)
        );
        preflightFailures.push(
          `${section.objective}: duas metas antigas para ${section.rows[rowIndex].code}`
        );
      }
    }
  }
  if (preflightFailures.length > 0) {
    console.warn(
      `Seed PAS ${year}: resultados sem correspondência inequívoca serão preservados em metas arquivadas (${preflightFailures.join(", ")}).`
    );
  }
  const directiveMap = new Map<string, number>();
  const objectiveMap = new Map<string, number>();
  for (const section of source) {
    let directiveId = directiveMap.get(section.directiveSlug);
    if (!directiveId) {
      const slug = `pas-${year}-${section.directiveSlug}`;
      const existingDirective = existingDirectives.find((directive) => directive.slug === slug);
      if (existingDirective) {
        directiveId = existingDirective.id;
        await db
          .update(directives)
          .set({ name: section.directive })
          .where(eq(directives.id, directiveId));
      } else {
        const [created] = await db
          .insert(directives)
          .values({ name: section.directive, slug, cycle })
          .returning();
        directiveId = created.id;
      }
      directiveMap.set(section.directiveSlug, directiveId);
    }

    const objectiveKey = `${section.directiveSlug}:${section.objectiveCode}`;
    const [existingObjective] = await db
      .select()
      .from(objectives)
      .where(
        and(
          eq(objectives.directiveId, directiveId),
          eq(objectives.code, section.objectiveCode)
        )
      );
    const objectiveData = {
      name: section.objective,
      slug: `pas-${year}-${section.directiveSlug}-${section.objectiveCode.toLowerCase()}`,
      orderNum: Number(section.objectiveCode.replace("OBJ", "")),
    };
    const objective = existingObjective
      ? (
          await db
            .update(objectives)
            .set(objectiveData)
            .where(eq(objectives.id, existingObjective.id))
            .returning()
        )[0]
      : (
          await db
            .insert(objectives)
            .values({ directiveId, code: section.objectiveCode, ...objectiveData })
            .returning()
        )[0];
    objectiveMap.set(objectiveKey, objective.id);

    const existingTemplates = await db
      .select()
      .from(goalTemplates)
      .where(
        and(
          eq(goalTemplates.objectiveId, objective.id),
          eq(goalTemplates.year, year)
        )
      );
    const existingResultTemplateIds = new Set(
      existingTemplates.length
        ? (
            await db
              .select({ goalTemplateId: goalResults.goalTemplateId })
              .from(goalResults)
              .where(
                and(
                  inArray(
                    goalResults.goalTemplateId,
                    existingTemplates.map((template) => template.id)
                  ),
                  eq(goalResults.year, year)
                )
              )
          ).map((result) => result.goalTemplateId)
        : []
    );

    const usedTemplateIds = new Set<number>();
    const matchPlans = section.rows.map((row) => {
      const candidates = existingTemplates.filter(
        (template) => !usedTemplateIds.has(template.id)
      );
      const textMatches = candidates.filter((template) =>
        isSameMonitoringRow(template, row)
      );
      const sameCodeMatches = textMatches.filter(
        (template) => normalized(template.metaNo) === normalized(row.code)
      );
      const exactMatches = sameCodeMatches.length > 0 ? sameCodeMatches : textMatches;
      const matchedTemplate = selectSafeTemplateMatch(
        exactMatches,
        existingResultTemplateIds,
        ambiguousResultTemplateIds
      );

      if (matchedTemplate) usedTemplateIds.add(matchedTemplate.id);
      return { row, matchedTemplate };
    });

    const unmatchedTemplatesWithResults = existingTemplates.filter(
      (template) =>
        existingResultTemplateIds.has(template.id) && !usedTemplateIds.has(template.id)
    );
    if (unmatchedTemplatesWithResults.length > 0) {
      const retired = unmatchedTemplatesWithResults.filter((template) =>
        retiredLegacyCodes.has(template.metaNo || "")
      );
      const needsReview = unmatchedTemplatesWithResults.filter(
        (template) => !retiredLegacyCodes.has(template.metaNo || "")
      );
      if (retired.length > 0) {
        console.warn(
          `Seed PAS ${year}: ${retired.map((template) => template.metaNo).join(", ")} não possui equivalente no PMS e foi arquivada com seus resultados históricos preservados.`
        );
      }
      if (needsReview.length > 0) {
        console.warn(
          `Seed PAS ${year}: ${needsReview.length} meta(s) com resultado não tiveram associação inequívoca em ${section.objective}; os registros foram arquivados para revisão, sem excluir resultados.`
        );
      }
    }
    const additions = matchPlans.filter((plan) => !plan.matchedTemplate).length;
    const archived = existingTemplates.filter(
      (template) => !usedTemplateIds.has(template.id)
    ).length;
    console.log(
      `Seed PAS ${year}: ${section.objective} — ${matchPlans.length} source, ${additions} new, ${archived} archived.`
    );

    // Move every existing template out of the incoming order range first.
    // This permits reordering while preserving IDs (and linked result records).
    const archiveTimestamp = new Date();
    for (const template of existingTemplates) {
      await db
        .update(goalTemplates)
        .set(getTemplateArchiveState(template, {
          isUsed: usedTemplateIds.has(template.id),
          hasResult: existingResultTemplateIds.has(template.id),
          isAmbiguous: ambiguousResultTemplateIds.has(template.id),
          isRetired: retiredLegacyCodes.has(template.metaNo || ""),
          archivedAt: archiveTimestamp,
        }))
        .where(eq(goalTemplates.id, template.id));
    }

    for (let index = 0; index < section.rows.length; index++) {
      const { row, matchedTemplate } = matchPlans[index];
      const templateData = {
        orderNum: index + 1,
        metaNo: row.code,
        metaDescription: row.description,
        actions: row.actions || "",
        monitoringIndicator: row.indicator || "",
        baselineIndicator: row.baselineValue || row.baselineUnit || "",
        planTarget: row.planTarget || "",
        unitOfMeasure: row.targetUnit || "",
        sector: row.sector || null,
        baselineValue: row.baselineValue || null,
        baselineYear: row.baselineYear || null,
        baselineUnit: row.baselineUnit || null,
        annualTargets: annualTargetsFromRow(row),
        nature: row.nature || null,
        lowerIsBetter:
          typeof row.lowerIsBetter === "boolean" ? (row.lowerIsBetter ? 1 : 0) : null,
        validationNotes: row.validationNotes || {},
        annualTarget2026: row.target2026 || null,
        annualTarget2027: row.target2027 || null,
        archivedAt: null,
        archivedReason: null,
      };
      if (matchedTemplate) {
        await db
          .update(goalTemplates)
          .set(templateData)
          .where(eq(goalTemplates.id, matchedTemplate.id));
      } else {
        await db.insert(goalTemplates).values({
          objectiveId: objective.id,
          year,
          ...templateData,
        });
      }
    }
  }

  const allAccounts = await db.select().from(accounts);
  const originalDirectives = new Map(
    (await db.select().from(directives).where(eq(directives.cycle, "RDQA_2025")))
      .map((directive) => [directive.slug, directive.id])
  );
  const pasObjectiveIds = new Set(objectiveMap.values());
  for (const accountMapping of ACCOUNTS) {
    const account = allAccounts.find((item) => item.username === accountMapping.username);
    const originalDirectiveId = originalDirectives.get(accountMapping.directiveSlug);
    if (!account || account.managedByAdmin === 1) continue;

    const desiredPasObjectiveIds = new Set<number>();
    const pasTargets = accountMapping.pasTargets || [{
      directiveSlug: accountMapping.directiveSlug,
      objectiveCodes: accountMapping.objectiveCodes,
    }];
    for (const target of pasTargets) {
      for (const objectiveCode of target.objectiveCodes) {
        const objectiveId = objectiveMap.get(`${target.directiveSlug}:${objectiveCode}`);
        if (objectiveId) desiredPasObjectiveIds.add(objectiveId);
      }
    }

    // Keep permissions for this PAS cycle declarative. This repairs stale
    // code-based grants without touching RDQA permissions or any results.
    const accountPermissions = await db
      .select()
      .from(permissions)
      .where(eq(permissions.accountId, account.id));
    for (const permission of accountPermissions) {
      if (pasObjectiveIds.has(permission.objectiveId) && !desiredPasObjectiveIds.has(permission.objectiveId)) {
        await db.delete(permissions).where(eq(permissions.id, permission.id));
      }
    }

    if (!originalDirectiveId) continue;
    for (const objectiveCode of accountMapping.objectiveCodes) {
      const objectiveId = (await db
        .select({ id: objectives.id })
        .from(objectives)
        .where(
          and(
            eq(objectives.directiveId, originalDirectiveId),
            eq(objectives.code, objectiveCode)
          )
        ))[0]?.id;
      if (objectiveId) {
        const [existingPermission] = await db
          .select()
          .from(permissions)
          .where(
            and(
              eq(permissions.accountId, account.id),
              eq(permissions.objectiveId, objectiveId)
            )
          );
        if (!existingPermission) {
          await db.insert(permissions).values({ accountId: account.id, objectiveId });
        }
      }
    }

    for (const objectiveId of Array.from(desiredPasObjectiveIds)) {
      const [existingPermission] = await db
        .select()
        .from(permissions)
        .where(
          and(
            eq(permissions.accountId, account.id),
            eq(permissions.objectiveId, objectiveId)
          )
        );
      if (!existingPermission) {
        await db.insert(permissions).values({ accountId: account.id, objectiveId });
      }
    }
  }

  const sanitationAccount = allAccounts.find((account) => account.username === "semus_vs5");
  const sanitationObjective = objectiveMap.get("vigilancia-sanitaria:OBJ1");
  if (sanitationAccount && sanitationAccount.managedByAdmin !== 1 && sanitationObjective) {
    const [existingPermission] = await db
      .select()
      .from(permissions)
      .where(
        and(
          eq(permissions.accountId, sanitationAccount.id),
          eq(permissions.objectiveId, sanitationObjective)
        )
      );
    if (!existingPermission) {
      await db.insert(permissions).values({
        accountId: sanitationAccount.id,
        objectiveId: sanitationObjective,
      });
    }
  }
  console.log(`Seed PAS: synchronized ${source.length} objectives for ${cycle}.`);
}
