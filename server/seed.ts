import { db } from "./db";
import { directives, objectives, accounts, permissions } from "@shared/schema";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";

const TAXONOMY = [
  {
    name: "ATENÇÃO BÁSICA",
    slug: "atencao-basica",
    objectives: [
      { code: "OBJ1", name: "APS MUNICIPAL" },
      { code: "OBJ2", name: "SAÚDE BUCAL" },
      { code: "OBJ3", name: "PICS" },
    ],
  },
  {
    name: "MÉDIA E ALTA COMPLEXIDADE",
    slug: "media-alta-complexidade",
    objectives: [
      { code: "OBJ1", name: "SAÚDE MENTAL" },
      { code: "OBJ2", name: "ATENDIMENTOS SM" },
      { code: "OBJ3", name: "QUALIFICAÇÃO SM" },
      { code: "OBJ4", name: "ATENDIMENTO ESPECIALIZADO" },
      { code: "OBJ5", name: "REGULAÇÃO/CONTROLE/AUDITORIA" },
      { code: "OBJ6", name: "FISIOTERAPIA" },
      { code: "OBJ7", name: "UPA" },
      { code: "OBJ8", name: "HOSPITAL BOM PASTOR" },
    ],
  },
  {
    name: "ASSISTÊNCIA FARMACÊUTICA",
    slug: "assistencia-farmaceutica",
    objectives: [
      { code: "OBJ1", name: "QUALIFICAÇÃO DA FARMÁCIA" },
    ],
  },
  {
    name: "VIGILÂNCIA EM SAÚDE",
    slug: "vigilancia-saude",
    objectives: [
      { code: "OBJ1", name: "VIGILÂNCIA EM SAÚDE/EPID/SITUAÇÃO" },
      { code: "OBJ2", name: "VIGILÂNCIA AMBIENTAL" },
      { code: "OBJ3", name: "SAÚDE DO TRABALHADOR" },
      { code: "OBJ4", name: "ZOONOSES" },
      { code: "OBJ5", name: "VIGILÂNCIA SANITÁRIA" },
    ],
  },
  {
    name: "ADMINISTRAÇÃO GERAL",
    slug: "administracao-geral",
    objectives: [
      { code: "OBJ1", name: "QUALIFICAÇÃO DO PLANEJAMENTO" },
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
    console.log("Seed: data already exists, skipping.");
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
