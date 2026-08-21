import { db } from "./db";
import { directives, objectives, accounts, permissions, goalTemplates, goalResults } from "@shared/schema";
import bcrypt from "bcrypt";
import { eq, and, inArray } from "drizzle-orm";
import { readFileSync, existsSync } from "fs";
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
}

const ACCOUNTS: PermissionMapping[] = [
  { username: "semus_ab13", directiveSlug: "atencao-basica", objectiveCodes: ["OBJ1", "OBJ3"] },
  { username: "semus_ab2", directiveSlug: "atencao-basica", objectiveCodes: ["OBJ2"] },
  { username: "semus_mac123", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ1", "OBJ2", "OBJ3"] },
  { username: "semus_mac4", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ4"] },
  { username: "semus_mac5", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ5"] },
  { username: "semus_mac6", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ6"] },
  { username: "semus_mac7", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ7"] },
  { username: "semus_mac8", directiveSlug: "media-alta-complexidade", objectiveCodes: ["OBJ8"] },
  { username: "semus_af1", directiveSlug: "assistencia-farmaceutica", objectiveCodes: ["OBJ1"] },
  { username: "semus_vs124", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ1", "OBJ2", "OBJ4"] },
  { username: "semus_vs3", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ3"] },
  { username: "semus_vs5", directiveSlug: "vigilancia-saude", objectiveCodes: ["OBJ5"] },
  { username: "semus_adm1", directiveSlug: "administracao-geral", objectiveCodes: ["OBJ1"] },
];

export async function seed() {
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
      const passwordHash = await bcrypt.hash("saude123", 10);

      await db
        .insert(accounts)
        .values({ username: "semus_admin", passwordHash, role: "ADMIN", mustChangePassword: 1 });

      const allObjectives = await db.select().from(objectives);
      const allDirs = await db.select().from(directives);

      for (const acc of ACCOUNTS) {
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
        const passwordHash = await bcrypt.hash("saude123", 10);
        await db
          .insert(accounts)
          .values({ username: "semus_admin", passwordHash, role: "ADMIN", mustChangePassword: 1 });
        console.log("Seed: admin account created.");
      }

      const resetNeeded = process.env.RESET_PASSWORDS === "1";
      if (resetNeeded) {
        console.log("Seed: RESET_PASSWORDS=1, resetting all passwords to default...");
        const passwordHash = await bcrypt.hash("saude123", 10);
        await db.update(accounts).set({ passwordHash, mustChangePassword: 1 });
        console.log("Seed: passwords reset.");
      }
    }

    await seedGoalTemplates();
    await seedPas(2026);
    await seedPas(2027);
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
  const passwordHash = await bcrypt.hash("saude123", 10);

  const [adminAccount] = await db
    .insert(accounts)
    .values({ username: "semus_admin", passwordHash, role: "ADMIN", mustChangePassword: 1 })
    .returning();
  console.log(`Seed: admin account created (id=${adminAccount.id}).`);

  for (const acc of ACCOUNTS) {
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

  await seedGoalTemplates();
  await seedPas(2026);
  await seedPas(2027);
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

async function seedPas(year: 2026 | 2027) {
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
      target2026: string;
      target2027: string;
    }>;
  }>;

  const existingDirectives = await db
    .select()
    .from(directives)
    .where(eq(directives.cycle, cycle));
  const normalized = (value: string | null) => (value || "").replace(/\s+/g, " ").trim();
  const legacyCodeAliases: Record<string, string[]> = {
    "1.1.9": ["1.1.91.1.10"],
  };
  const retiredLegacyCodes = new Set(["3.5.5", "6.1.8"]);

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
    const sourceCodeCounts = new Map<string, number>();
    for (const row of section.rows) {
      sourceCodeCounts.set(row.code, (sourceCodeCounts.get(row.code) || 0) + 1);
    }
    const resultTemplateMappings = new Map<number, number>();
    for (const template of templates.filter((item) => resultTemplateIds.has(item.id))) {
      const matchingRowIndexes: number[] = [];
      section.rows.forEach((row, rowIndex) => {
        const acceptedCodes = new Set([
          row.code,
          ...(legacyCodeAliases[row.code] || []),
        ]);
        if (!template.metaNo || !acceptedCodes.has(template.metaNo)) return;
        if (sourceCodeCounts.get(row.code) === 1) {
          matchingRowIndexes.push(rowIndex);
          return;
        }
        const rowAction = normalized(row.actions);
        const templateAction = normalized(template.actions);
        const isMatch = rowAction || templateAction
          ? rowAction === templateAction
          : (
          normalized(template.metaDescription) === normalized(row.description) &&
          normalized(template.monitoringIndicator) === normalized(row.indicator)
        );
        if (isMatch) matchingRowIndexes.push(rowIndex);
      });
      if (matchingRowIndexes.length !== 1) {
        preflightFailures.push(`${section.objective}: ${template.metaNo ?? "sem código"}`);
      } else {
        const rowIndex = matchingRowIndexes[0];
        const alreadyMappedTemplateId = resultTemplateMappings.get(rowIndex);
        if (alreadyMappedTemplateId) {
          preflightFailures.push(
            `${section.objective}: duas metas antigas para ${section.rows[rowIndex].code}`
          );
        } else {
          resultTemplateMappings.set(rowIndex, template.id);
        }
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

    const sourceCodeCounts = new Map<string, number>();
    for (const row of section.rows) {
      sourceCodeCounts.set(row.code, (sourceCodeCounts.get(row.code) || 0) + 1);
    }
    const usedTemplateIds = new Set<number>();
    const matchPlans = section.rows.map((row) => {
      const rowAction = normalized(row.actions);
      const acceptedCodes = new Set([row.code, ...(legacyCodeAliases[row.code] || [])]);
      const candidates = existingTemplates.filter(
        (template) =>
          !usedTemplateIds.has(template.id) &&
          !!template.metaNo &&
          acceptedCodes.has(template.metaNo)
      );
      const exactMatch = candidates.find((template) => {
        const templateAction = normalized(template.actions);
        if (rowAction || templateAction) {
          return rowAction === templateAction;
        }
        return (
          normalized(template.metaDescription) === normalized(row.description) &&
          normalized(template.monitoringIndicator) === normalized(row.indicator)
        );
      });
      let matchedTemplate = exactMatch;

      // A unique PMS code is a stable identity even if editorial text was
      // corrected by the source document. Repeated codes must match their
      // individual action instead and never share a result arbitrarily.
      if (!matchedTemplate && sourceCodeCounts.get(row.code) === 1) {
        const candidatesWithResults = candidates.filter((template) =>
          existingResultTemplateIds.has(template.id)
        );
        if (candidatesWithResults.length === 1) {
          matchedTemplate = candidatesWithResults[0];
        } else if (candidatesWithResults.length === 0) {
          matchedTemplate = candidates.find((template) => template.orderNum > 0) ?? candidates[0];
        }
      }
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
    for (const template of existingTemplates) {
      await db
        .update(goalTemplates)
        .set({ orderNum: -template.id })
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
        annualTarget2026: row.target2026 || null,
        annualTarget2027: row.target2027 || null,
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
  for (const accountMapping of ACCOUNTS) {
    const account = allAccounts.find((item) => item.username === accountMapping.username);
    const originalDirectiveId = originalDirectives.get(accountMapping.directiveSlug);
    if (!account || !originalDirectiveId) continue;
    for (const objectiveCode of accountMapping.objectiveCodes) {
      const objectiveId = objectiveMap.get(`${accountMapping.directiveSlug}:${objectiveCode}`);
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
  }

  const sanitationAccount = allAccounts.find((account) => account.username === "semus_vs5");
  const sanitationObjective = objectiveMap.get("vigilancia-sanitaria:OBJ1");
  if (sanitationAccount && sanitationObjective) {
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
