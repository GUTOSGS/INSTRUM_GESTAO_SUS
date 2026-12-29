import assert from "node:assert/strict";
import { checkFile, checkFileInfo, contentMatchesExtension, FileError } from "../server/files";
import { objectStorage } from "../server/object-storage";
import { expandObjectives, planTeamAccounts, temporaryPassword } from "../server/team";
import { createAccountSchema, documentLinksSchema } from "../shared/schema";
import { fileExtension } from "../shared/files";

const pdf = Buffer.from("%PDF-1.7 teste");
assert.deepEqual(checkFile("Relatório ação.PDF", pdf), { fileName: "Relatório ação.pdf", mimeType: "application/pdf" });
assert.equal(checkFile("../../etc/x.pdf", pdf).fileName.includes("/"), false);
for (const [name, content] of [
  ["pagina.html", pdf], ["foto.png", pdf], ["vazio.pdf", Buffer.alloc(0)], ["sem-extensao", pdf], [undefined, pdf], ["x.constructor", pdf],
] as Array<[unknown, Buffer]>) {
  assert.throws(() => checkFile(name, content), FileError, String(name));
}
assert.equal(checkFileInfo("a.pdf", 100 * 1024 * 1024, 100).fileName, "a.pdf");
assert.throws(() => checkFileInfo("a.pdf", 100 * 1024 * 1024 + 1, 100), FileError);
assert.throws(() => checkFileInfo("a.pdf", 11 * 1024 * 1024), FileError);
assert.throws(() => checkFileInfo("a.pdf", NaN, 100), FileError);
assert.equal(objectStorage({} as NodeJS.ProcessEnv), null);
assert.equal(contentMatchesExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "jpg"), true);
assert.equal(contentMatchesExtension(Buffer.from("a;b\n1;2"), "csv"), true);
assert.equal(fileExtension("a.b.DOCX"), "docx");

const plan = planTeamAccounts([{ id: 7, name: "Saúde Bucal", number: "2.2" }, { id: 8, name: "Novo", number: "" }]);
assert.deepEqual(plan.map((item) => [item.username, item.role, item.objectiveIds]), [
  ["semus_2_2", "EDITOR", [7]], ["semus_obj2", "EDITOR", [8]],
  ["secretario_saude", "VIEWER", []], ["auditoria", "VIEWER", []],
]);
assert.deepEqual(expandObjectives([{ id: 1, key: "a" }, { id: 2, key: "b" }, { id: 3, key: "a" }], [1]), [1, 3]);
assert.match(temporaryPassword(), /^[a-z2-9]{10}$/);
assert.equal(createAccountSchema.safeParse({ username: "a b", password: "12345678", displayName: "", role: "EDITOR", objectiveIds: [] }).success, false);

assert.equal(documentLinksSchema.safeParse({ pmsUrl: "/api/documentos-oficiais/3" }).success, true);
assert.equal(documentLinksSchema.safeParse({ pmsUrl: "javascript:alert(1)" }).success, false);
console.log("test_team_files: OK");
process.exit(0);
