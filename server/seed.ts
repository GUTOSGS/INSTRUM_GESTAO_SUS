import { db } from "./db";
import { directives, objectives, accounts, permissions } from "@shared/schema";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";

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

  for (const acc of ACCOUNTS) {
    const [insertedAccount] = await db
      .insert(accounts)
      .values({ username: acc.username, passwordHash })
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
}
