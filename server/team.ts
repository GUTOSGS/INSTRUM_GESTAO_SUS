/**
 * Usuários da equipe: criação, perfil, objetivos e o preparo em lote (um
 * usuário por objetivo da PAS, mais Secretário de Saúde e Auditoria).
 */
import type { Express, Request, Response } from "express";
import { randomInt } from "node:crypto";
import bcrypt from "bcrypt";
import ExcelJS from "exceljs";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import {
  accounts, createAccountSchema, directives, goalTemplates, objectives, permissions,
  updateAccountSchema, type Account,
} from "@shared/schema";
import { db } from "./db";
import { storage } from "./storage";
import { endSessions, isGuessablePassword } from "./security";

const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function temporaryPassword(length = 10) {
  return Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join("");
}

type PasObjective = { id: number; key: string; year: number; name: string; number: string };

/** Objetivos de todas as PAS. `key` identifica o mesmo objetivo em anos diferentes. */
async function getPasObjectives(): Promise<PasObjective[]> {
  const rows = await db.select({
    id: objectives.id, code: objectives.code, name: objectives.name,
    slug: directives.slug, cycle: directives.cycle,
  }).from(objectives)
    .innerJoin(directives, eq(directives.id, objectives.directiveId))
    .where(like(directives.cycle, "PAS\\_%"));
  const templates = rows.length
    ? await db.select({ objectiveId: goalTemplates.objectiveId, metaNo: goalTemplates.metaNo })
      .from(goalTemplates).where(inArray(goalTemplates.objectiveId, rows.map((row) => row.id)))
      .orderBy(asc(goalTemplates.orderNum))
    : [];
  return rows.map((row) => {
    const year = Number(row.cycle.slice(4));
    const slug = row.slug.replace(new RegExp(`^pas-${year}-`), "");
    // "2.2.14" -> objetivo 2.2
    const number = templates
      .filter((template) => template.objectiveId === row.id)
      .map((template) => /^(\d+\.\d+)\.\d+/.exec(template.metaNo || "")?.[1])
      .find(Boolean) ?? "";
    return { id: row.id, key: `${slug}:${row.code}`, year, name: row.name, number };
  }).sort((a, b) => a.year - b.year || a.number.localeCompare(b.number, "pt-BR", { numeric: true }) || a.id - b.id);
}

/** Os mesmos objetivos em todos os anos da PAS. */
export function expandObjectives(all: Array<{ id: number; key: string }>, ids: number[]) {
  const keys = new Set(all.filter((item) => ids.includes(item.id)).map((item) => item.key));
  return all.filter((item) => keys.has(item.key)).map((item) => item.id);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Troca as permissões da PAS; as do ciclo histórico ficam como estão. */
async function setPasPermissions(tx: Tx, accountId: number, all: PasObjective[], ids: number[]) {
  const pasIds = all.map((item) => item.id);
  if (pasIds.length) {
    await tx.delete(permissions).where(and(eq(permissions.accountId, accountId), inArray(permissions.objectiveId, pasIds)));
  }
  const wanted = expandObjectives(all, ids);
  if (wanted.length) await tx.insert(permissions).values(wanted.map((objectiveId) => ({ accountId, objectiveId })));
}

async function currentPasYear() {
  const years = await storage.getPasYears();
  return years.find((item) => item.isCurrent === 1)?.year ?? years[years.length - 1]?.year ?? null;
}

type NewAccount = { username: string; displayName: string; role: "EDITOR" | "VIEWER"; objectiveIds: number[] };

/** Os acessos da equipe para uma PAS. Exportado para teste. */
export function planTeamAccounts(focus: Array<{ id: number; name: string; number: string }>): NewAccount[] {
  return [
    ...focus.map((objective, index) => ({
      username: `semus_${objective.number ? objective.number.replace(".", "_") : `obj${index + 1}`}`,
      displayName: [objective.number, objective.name].filter(Boolean).join(" "),
      role: "EDITOR" as const,
      objectiveIds: [objective.id],
    })),
    { username: "secretario_saude", displayName: "Secretário de Saúde", role: "VIEWER", objectiveIds: [] },
    { username: "auditoria", displayName: "Auditoria", role: "VIEWER", objectiveIds: [] },
  ];
}

export function registerTeamRoutes(app: Express, deps: {
  requireAdminAccount: (req: Request, res: Response) => Promise<Account | null>;
}) {
  app.get("/api/admin/accounts", async (req, res) => {
    if (!await deps.requireAdminAccount(req, res)) return;
    const [rows, grants, all, focusYear] = await Promise.all([
      db.select({
        id: accounts.id, username: accounts.username, role: accounts.role, displayName: accounts.displayName,
        active: accounts.active, mustChangePassword: accounts.mustChangePassword,
      }).from(accounts).orderBy(asc(accounts.username)),
      db.select().from(permissions),
      getPasObjectives(),
      currentPasYear(),
    ]);
    const focus = all.filter((item) => item.year === focusYear);
    return res.json({
      year: focusYear,
      objectives: focus.map(({ id, name, number }) => ({ id, name, number })),
      accounts: rows.map((row) => ({
        ...row,
        active: row.active === 1,
        objectiveIds: focus
          .filter((item) => grants.some((grant) => grant.accountId === row.id && grant.objectiveId === item.id))
          .map((item) => item.id),
      })),
    });
  });

  app.post("/api/admin/accounts", async (req, res) => {
    const admin = await deps.requireAdminAccount(req, res);
    if (!admin) return;
    const parsed = createAccountSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Dados inválidos." });
    const { username, password, displayName, role, objectiveIds } = parsed.data;
    if (isGuessablePassword(username, password)) {
      return res.status(400).json({ message: "A senha não pode ser igual ao nome de usuário." });
    }
    if (await storage.getAccountByUsername(username)) {
      return res.status(409).json({ message: `O usuário ${username} já existe.` });
    }
    const all = await getPasObjectives();
    const passwordHash = await bcrypt.hash(password, 10);
    const id = await db.transaction(async (tx) => {
      const [created] = await tx.insert(accounts)
        .values({ username, passwordHash, displayName, role, managedByAdmin: 1 }).returning({ id: accounts.id });
      await setPasPermissions(tx, created.id, all, role === "EDITOR" ? objectiveIds : []);
      return created.id;
    });
    await storage.createAuditLog({
      accountId: admin.id, action: "ADMIN_CREATE_ACCOUNT", details: JSON.stringify({ id, username, role }),
    });
    return res.status(201).json({ id });
  });

  app.patch("/api/admin/accounts/:id", async (req, res) => {
    const admin = await deps.requireAdminAccount(req, res);
    if (!admin) return;
    const id = Number(req.params.id);
    const parsed = updateAccountSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || "Dados inválidos." });
    const target = Number.isInteger(id) ? await storage.getAccountById(id) : undefined;
    if (!target) return res.status(404).json({ message: "Conta não encontrada." });
    const { displayName, active } = parsed.data;
    const role = parsed.data.role ?? target.role;
    if (target.id === admin.id && (active === false || role !== "ADMIN")) {
      return res.status(400).json({ message: "Você não pode desativar nem rebaixar a sua própria conta." });
    }
    const objectiveIds = role === "EDITOR" ? parsed.data.objectiveIds : [];
    const all = await getPasObjectives();
    await db.transaction(async (tx) => {
      await tx.update(accounts).set({
        role, managedByAdmin: 1, updatedAt: new Date(),
        ...(displayName !== undefined ? { displayName } : {}),
        ...(active !== undefined ? { active: active ? 1 : 0 } : {}),
      }).where(eq(accounts.id, id));
      if (objectiveIds) await setPasPermissions(tx, id, all, objectiveIds);
    });
    if (active === false) await endSessions(id);
    await storage.createAuditLog({
      accountId: admin.id, action: "ADMIN_UPDATE_ACCOUNT",
      details: JSON.stringify({ id, username: target.username, ...parsed.data }),
    });
    return res.json({ ok: true });
  });

  /**
   * Cria os acessos que faltam e devolve a planilha com as senhas provisórias.
   * As senhas só aparecem nessa planilha: o banco guarda apenas o hash. Com
   * `renewUnused`, quem ainda está com a senha provisória recebe outra, para
   * quando a primeira planilha se perdeu. Quem já trocou a senha não é tocado.
   */
  app.post("/api/admin/accounts/equipe", async (req, res) => {
    const admin = await deps.requireAdminAccount(req, res);
    if (!admin) return;
    const year = await currentPasYear();
    const all = await getPasObjectives();
    const focus = all.filter((item) => item.year === year);
    if (!focus.length) return res.status(400).json({ message: "Cadastre a PAS antes de criar os acessos." });
    const plan = planTeamAccounts(focus);
    const existing = new Map((await db.select({
      id: accounts.id, username: accounts.username, role: accounts.role,
      active: accounts.active, mustChangePassword: accounts.mustChangePassword,
    }).from(accounts).where(inArray(accounts.username, plan.map((item) => item.username))))
      .map((row) => [row.username, row]));
    const created = await Promise.all(plan.filter((item) => !existing.has(item.username)).map(async (item) => {
      const password = temporaryPassword();
      return { ...item, password, passwordHash: await bcrypt.hash(password, 10) };
    }));
    const unused = req.body?.renewUnused === true
      ? Array.from(existing.values()).filter((row) => row.active === 1 && row.mustChangePassword === 1 && row.role !== "ADMIN")
      : [];
    const candidates = await Promise.all(unused.map(async ({ id, username }) => {
      const password = temporaryPassword();
      return { id, username, password, passwordHash: await bcrypt.hash(password, 10) };
    }));
    const renewed: typeof candidates = [];

    const deactivated = await db.transaction(async (tx) => {
      for (const { username, displayName, role, passwordHash, objectiveIds } of created) {
        const [row] = await tx.insert(accounts)
          .values({ username, displayName, role, passwordHash, managedByAdmin: 1 }).returning({ id: accounts.id });
        await setPasPermissions(tx, row.id, all, objectiveIds);
      }
      for (const item of candidates) {
        // Repete a condição: a pessoa pode ter trocado a senha neste intervalo.
        const rows = await tx.update(accounts).set({ passwordHash: item.passwordHash, updatedAt: new Date() })
          .where(and(eq(accounts.id, item.id), eq(accounts.mustChangePassword, 1), eq(accounts.active, 1)))
          .returning({ id: accounts.id });
        if (rows.length) renewed.push(item);
      }
      if (req.body?.deactivateUnused !== true) return [];
      // Contas antigas em grupo que nunca trocaram a senha inicial (igual ao nome de usuário).
      return tx.update(accounts).set({ active: 0, managedByAdmin: 1, updatedAt: new Date() }).where(and(
        eq(accounts.role, "EDITOR"), eq(accounts.managedByAdmin, 0),
        eq(accounts.mustChangePassword, 1), eq(accounts.active, 1)
      )).returning({ username: accounts.username });
    });
    for (const item of renewed) await endSessions(item.id);
    await storage.createAuditLog({
      accountId: admin.id, year, action: "ADMIN_CREATE_TEAM",
      details: JSON.stringify({
        created: created.map((item) => item.username), deactivated: deactivated.map((item) => item.username),
        renewed: renewed.map((item) => item.username),
      }),
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Acessos");
    const site = `${req.protocol}://${req.get("host")}`;
    sheet.columns = [
      { header: "Objetivo / função", width: 52 }, { header: "Nome de quem vai usar", width: 32 },
      { header: "Usuário", width: 20 }, { header: "Senha provisória", width: 20 },
      { header: "O que pode fazer", width: 44 }, { header: "Endereço do site", width: 48 },
    ];
    for (const item of plan) {
      const password = [...created, ...renewed].find((row) => row.username === item.username)?.password;
      sheet.addRow([
        item.displayName, "", item.username,
        password ?? "já existia (use Resetar)",
        item.role === "EDITOR" ? "Preenche este objetivo e exporta" : "Consulta e exporta tudo, sem editar",
        site,
      ]);
    }
    sheet.addRow([]);
    sheet.addRow(["A senha é provisória: no primeiro acesso o site pede a troca. Entregue a cada pessoa só a linha dela e apague esta planilha depois."]);
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF004552" } };
    const content = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="acessos_semus_${year}.xlsx"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Created", String(created.length));
    res.setHeader("X-Renewed", String(renewed.length));
    res.setHeader("X-Deactivated", String(deactivated.length));
    return res.send(Buffer.from(content));
  });
}
