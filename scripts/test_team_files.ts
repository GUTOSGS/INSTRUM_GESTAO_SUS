import assert from "node:assert/strict";
import { checkFile, checkFileInfo, contentMatchesExtension, FileError } from "../server/files";
import { objectStorage } from "../server/object-storage";
import { cleanLinks, splitLinks } from "../shared/links";
import { expandObjectives, planTeamAccounts, temporaryPassword } from "../server/team";
import { canEditAll, canSeeHistory, createAccountSchema, documentLinksSchema, type GoalResult, type GoalTemplate } from "../shared/schema";
import { deliveredResults, publicObjectiveView } from "../server/public-view";
import { fileExtension } from "../shared/files";
import { contentSecurityPolicy, createAttemptLimiter, isGuessablePassword } from "../server/security";

const pdf = Buffer.from("%PDF-1.7 teste");
assert.deepEqual(checkFile("Relatório ação.PDF", pdf), { fileName: "Relatório ação.pdf", mimeType: "application/pdf" });
assert.equal(checkFile("../../etc/x.pdf", pdf).fileName.includes("/"), false);
for (const [name, content] of [
  ["pagina.html", pdf], ["foto.png", pdf], ["vazio.pdf", Buffer.alloc(0)], ["sem-extensao", pdf], [undefined, pdf], ["x.constructor", pdf],
] as Array<[unknown, Buffer]>) {
  assert.throws(() => checkFile(name, content), FileError, String(name));
}
assert.equal(checkFileInfo("a.pdf", 10 * 1024 * 1024).fileName, "a.pdf");
assert.throws(() => checkFileInfo("a.pdf", 10 * 1024 * 1024 + 1), FileError);
assert.throws(() => checkFileInfo("a.pdf", NaN), FileError);
assert.equal(objectStorage({} as NodeJS.ProcessEnv), null);
assert.equal(contentMatchesExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "jpg"), true);
assert.equal(contentMatchesExtension(Buffer.from("a;b\n1;2"), "csv"), true);
assert.equal(fileExtension("a.b.DOCX"), "docx");

const plan = planTeamAccounts([{ id: 7, name: "Saúde Bucal", number: "2.2" }, { id: 8, name: "Novo", number: "" }]);
assert.deepEqual(plan.map((item) => [item.username, item.role, item.objectiveIds]), [
  ["semus_2_2", "EDITOR", [7]], ["semus_obj2", "EDITOR", [8]],
  ["secretario_saude", "MANAGER", []], ["auditoria", "VIEWER", []],
]);
assert.deepEqual(expandObjectives([{ id: 1, key: "a" }, { id: 2, key: "b" }, { id: 3, key: "a" }], [1]), [1, 3]);
assert.match(temporaryPassword(), /^[a-z2-9]{10}$/);
assert.equal(createAccountSchema.safeParse({ username: "a b", password: "12345678", displayName: "", role: "EDITOR", objectiveIds: [] }).success, false);

assert.equal(documentLinksSchema.safeParse({ pmsUrl: "/api/documentos-oficiais/3" }).success, true);
assert.equal(documentLinksSchema.safeParse({ pmsUrl: "javascript:alert(1)" }).success, false);
assert.equal(cleanLinks("Pasta: https://www.google.com/url?q=https://drive.google.com/drive/folders/abc_&source=gmail&ust=1&sa=E fim"), "Pasta: https://drive.google.com/drive/folders/abc_ fim");
assert.equal(cleanLinks("https://www.google.com/url?q=https%3A%2F%2Fa.br%2F%3Fx%3D1%26y%3D2&sa=D"), "https://a.br/?x=1&y=2");
assert.equal(cleanLinks("https://drive.google.com/x?q=1 SEI 123"), "https://drive.google.com/x?q=1 SEI 123");
assert.equal(cleanLinks("https://www.google.com/url?q=javascript:alert(1)"), "https://www.google.com/url?q=javascript:alert(1)");
assert.deepEqual(splitLinks("Ata: https://a.br/x?y=1, e www.b.br."), [
  { text: "Ata: " }, { text: "https://a.br/x?y=1", href: "https://a.br/x?y=1" }, { text: ", e " },
  { text: "www.b.br", href: "https://www.b.br" }, { text: "." },
]);
assert.deepEqual(splitLinks("javascript:alert(1) SEI 12"), [{ text: "javascript:alert(1) SEI 12" }]);
// Proteções de acesso
let clock = 0;
const limiter = createAttemptLimiter(3, () => clock);
assert.deepEqual([1, 2, 3, 4].map(() => limiter.take("a")), [true, true, true, false]);
assert.equal(limiter.take("b"), true);
clock += 15 * 60 * 1000;
assert.equal(limiter.take("a"), true);
assert.equal(isGuessablePassword("semus_vs3", " SEMUS_VS3 "), true);
assert.equal(isGuessablePassword("semus_vs3", "outra-senha"), false);
assert.match(contentSecurityPolicy({ AWS_ENDPOINT_URL_S3: "https://s3.exemplo.com/x" } as NodeJS.ProcessEnv), /connect-src 'self' https:\/\/s3\.exemplo\.com;/);

// Público: rascunho só com login
const view = {
  templates: [{ validationNotes: { Q1: "motivo" } }] as unknown as GoalTemplate[],
  results: [{ resultValue: "10" }] as unknown as GoalResult[],
  objectiveStatus: { status: "DRAFT", notes: "interno" as string | null, ragStatus: "DRAFT", ragNotes: "interno RAG" as string | null },
};
const none = { periods: new Set<"Q1">(), byCode: new Map() };
const hiddenView = publicObjectiveView(false, view, none);
assert.deepEqual([hiddenView.results, hiddenView.objectiveStatus.notes, hiddenView.resultsHidden], [[], null, true]);
assert.deepEqual(hiddenView.templates[0].validationNotes, {});
assert.equal(publicObjectiveView(true, view, none).results.length, 1);
for (const status of ["FINALIZED", "REVIEWED"]) {
  assert.equal(publicObjectiveView(false, { ...view, objectiveStatus: { ...view.objectiveStatus, status, notes: "ok" } }, none).results.length, 1);
}

// RDQAs e RAG aparecem ao público em separado, cada um depois de finalizado
const both = { ...view, results: [{ period: "Q3", resultValue: "3" }, { period: "RAG", resultValue: "9" }] as unknown as GoalResult[] };
const publicPeriods = (status: string, ragStatus: string) => {
  const seen = publicObjectiveView(false, { ...both, objectiveStatus: { ...view.objectiveStatus, status, ragStatus } }, none);
  return [seen.results.map((item) => item.period).join(), seen.objectiveStatus.notes, seen.objectiveStatus.ragNotes];
};
assert.deepEqual(publicPeriods("DRAFT", "DRAFT"), ["", null, null]);
assert.deepEqual(publicPeriods("FINALIZED", "DRAFT"), ["Q3", "interno", null]);
assert.deepEqual(publicPeriods("DRAFT", "FINALIZED"), ["RAG", null, "interno RAG"]);
assert.deepEqual(publicPeriods("REVIEWED", "REVIEWED"), ["Q3,RAG", "interno", "interno RAG"]);
const roles = ["ADMIN", "MANAGER", "VIEWER", "EDITOR", null] as const;
assert.deepEqual(roles.map((role) => canSeeHistory(role)), [true, true, true, false, false]);
assert.deepEqual(roles.map((role) => canEditAll(role)), [true, true, false, false, false]);

// RDQA já entregue continua público, com o valor entregue e sem os textos do banco
const official = deliveredResults(2026);
assert.deepEqual([Array.from(official.periods).sort(), official.byCode.size, deliveredResults(2099).byCode.size], [["Q1", "Q2"], 330, 0]);
const deliveredView = publicObjectiveView(false, { ...view, templates: [{ id: 7, metaNo: "1.1.1" }] as unknown as GoalTemplate[] }, official);
assert.deepEqual(deliveredView.results.map((item) => [item.period, item.resultValue]), [["Q1", "1,00"], ["Q2", "1,00"]]);
assert.equal(deliveredView.results.some((item) => "justification" in item), false);

console.log("test_team_files: OK");
process.exit(0);
