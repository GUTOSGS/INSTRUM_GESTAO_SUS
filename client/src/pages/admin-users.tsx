import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, FileSpreadsheet, KeyRound, Loader2, Pencil, RefreshCw, ShieldCheck, User, UserPlus } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { errorText, saveResponse } from "@/lib/upload";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import type { AccountRole } from "@shared/schema";

interface AccountInfo {
  id: number;
  username: string;
  displayName: string;
  role: AccountRole;
  active: boolean;
  mustChangePassword: number;
  objectiveIds: number[];
}
interface ObjectiveOption { id: number; name: string; number: string }
interface AccountsData { year: number | null; objectives: ObjectiveOption[]; accounts: AccountInfo[] }

const ACCOUNTS_KEY = ["/api/admin/accounts"];
const ROLES: Record<AccountRole, { label: string; hint: string; icon: typeof User }> = {
  EDITOR: { label: "Preenchimento", hint: "Preenche os objetivos marcados, anexa arquivos e exporta.", icon: User },
  VIEWER: { label: "Consulta", hint: "Vê e exporta tudo, sem editar nada.", icon: Eye },
  ADMIN: { label: "Administrador", hint: "Faz tudo, inclusive criar usuários.", icon: ShieldCheck },
};

function newPassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  // 248 é o maior múltiplo de 31 até 256: evita favorecer algumas letras.
  let result = "";
  while (result.length < 10) {
    const [byte] = Array.from(crypto.getRandomValues(new Uint8Array(1)));
    if (byte < 248) result += alphabet[byte % alphabet.length];
  }
  return result;
}

/** Cria ou edita um usuário. `account` nulo = usuário novo. */
function AccountDialog({ account, data, isSelf, onClose }: {
  account: AccountInfo | null;
  data: AccountsData;
  isSelf: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(newPassword);
  const [displayName, setDisplayName] = useState(account?.displayName ?? "");
  const [role, setRole] = useState<AccountRole>(account?.role ?? "EDITOR");
  const [active, setActive] = useState(account?.active ?? true);
  const [objectiveIds, setObjectiveIds] = useState<number[]>(account?.objectiveIds ?? []);

  const save = useMutation({
    mutationFn: async () => account
      ? apiRequest("PATCH", `/api/admin/accounts/${account.id}`, { displayName, role, active, objectiveIds })
      : apiRequest("POST", "/api/admin/accounts", { username, password, displayName, role, objectiveIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      toast({ title: account ? "Usuário atualizado" : `Usuário ${username} criado` });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? `Editar ${account.username}` : "Novo usuário"}</DialogTitle>
          <DialogDescription>{ROLES[role].hint}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          {!account && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="account-username">Usuário</Label>
                <Input id="account-username" value={username} autoComplete="off"
                  onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/\s/g, ""))} data-testid="input-account-username" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="account-password">Senha provisória</Label>
                <Input id="account-password" value={password} autoComplete="off" onChange={(event) => setPassword(event.target.value)} />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">Anote a senha agora: ela não aparece de novo. No primeiro acesso o site pede a troca.</p>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="account-name">Nome da pessoa ou do setor</Label>
            <Input id="account-name" value={displayName} maxLength={120} onChange={(event) => setDisplayName(event.target.value)} data-testid="input-account-name" />
          </div>
          <div className="space-y-1">
            <Label>Perfil</Label>
            <Select value={role} onValueChange={(value) => setRole(value as AccountRole)} disabled={isSelf}>
              <SelectTrigger data-testid="select-account-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(ROLES) as AccountRole[]).map((key) => <SelectItem key={key} value={key}>{ROLES[key].label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {role === "EDITOR" && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Objetivos que preenche (PAS {data.year} e demais anos)</legend>
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-3">
                {data.objectives.map((objective) => (
                  <label key={objective.id} className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={objectiveIds.includes(objective.id)}
                      onCheckedChange={(checked) => setObjectiveIds((current) =>
                        checked === true ? [...current, objective.id] : current.filter((id) => id !== objective.id))}
                    />
                    <span>{objective.number} {objective.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {account && !isSelf && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={active} onCheckedChange={setActive} data-testid="switch-account-active" />
              {active ? "Usuário ativo" : "Usuário desativado: não consegue entrar"}
            </label>
          )}
          {save.error && <p className="text-sm text-destructive">{errorText(save.error)}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={save.isPending} data-testid="button-save-account">
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetDialog({ account, onClose }: { account: AccountInfo; onClose: () => void }) {
  const { toast } = useToast();
  const [password, setPassword] = useState(newPassword);
  const reset = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/reset-password", { accountId: account.id, newPassword: password }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      toast({ title: "Senha resetada", description: `${account.username} deve trocar a senha no próximo acesso.` });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle data-testid="text-reset-title">Resetar senha</DialogTitle>
          <DialogDescription>Senha provisória para <strong>{account.username}</strong>. Anote antes de salvar.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); reset.mutate(); }}>
          <div className="space-y-2">
            <Label htmlFor="reset-new-password">Nova senha (mínimo 8 caracteres)</Label>
            <div className="flex gap-2">
              <Input id="reset-new-password" value={password} minLength={8} autoComplete="off"
                onChange={(event) => setPassword(event.target.value)} data-testid="input-reset-new-password" />
              <Button type="button" variant="outline" size="icon" aria-label="Gerar outra senha" onClick={() => setPassword(newPassword())}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>
          {reset.error && <p className="text-sm text-destructive" data-testid="text-reset-error">{errorText(reset.error)}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} data-testid="button-cancel-reset">Cancelar</Button>
            <Button type="submit" disabled={reset.isPending || password.length < 8} data-testid="button-confirm-reset">
              {reset.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Resetar senha
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TeamCard({ data }: { data: AccountsData }) {
  const { toast } = useToast();
  const [deactivateUnused, setDeactivateUnused] = useState(true);
  const [renewUnused, setRenewUnused] = useState(false);
  const create = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/admin/accounts/equipe", { deactivateUnused, renewUnused });
      const counts = { created: response.headers.get("X-Created"), renewed: response.headers.get("X-Renewed"), deactivated: response.headers.get("X-Deactivated") };
      await saveResponse(response, "acessos_semus.xlsx");
      return counts;
    },
    onSuccess: ({ created, renewed, deactivated }) => {
      setRenewUnused(false);
      const withPassword = Number(created) + Number(renewed);
      queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      toast({
        title: `${created} acessos criados${Number(renewed) ? ` e ${renewed} senhas novas` : ""}`,
        description: `${withPassword ? "A planilha com as senhas provisórias foi baixada. Guarde-a: as senhas não aparecem de novo." : "Todos os acessos já existiam, então a planilha foi baixada sem senhas."}${Number(deactivated) ? ` ${deactivated} contas antigas foram desativadas.` : ""}`,
      });
    },
    onError: (error: Error) => toast({ title: "Não foi possível criar os acessos", description: errorText(error), variant: "destructive" }),
  });
  return (
    <Card className="space-y-3 border-primary/20 bg-primary/5 p-4" data-testid="card-team">
      <div>
        <h3 className="font-semibold">Acessos da equipe</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Cria um usuário para cada um dos {data.objectives.length} objetivos da PAS {data.year}, mais um de consulta para o Secretário de Saúde
          e um para a Auditoria. Baixa uma planilha com usuário e senha provisória de cada um. Quem já existe não é alterado.
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={deactivateUnused} onCheckedChange={(checked) => setDeactivateUnused(checked === true)} data-testid="checkbox-deactivate-unused" />
        <span>Desativar as contas antigas em grupo que ainda usam a senha inicial (igual ao nome de usuário)</span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={renewUnused} onCheckedChange={(checked) => setRenewUnused(checked === true)} data-testid="checkbox-renew-unused" />
        <span>Gerar senhas novas para quem ainda não trocou a provisória (use se perdeu a planilha: as senhas anteriores deixam de valer)</span>
      </label>
      <Button onClick={() => create.mutate()} disabled={create.isPending || !data.objectives.length} data-testid="button-create-team">
        {create.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-2 h-4 w-4" />}
        Criar acessos e baixar a planilha
      </Button>
    </Card>
  );
}

export default function AdminUsersPanel() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery<AccountsData>({ queryKey: ACCOUNTS_KEY });
  const [editing, setEditing] = useState<AccountInfo | "new" | null>(null);
  const [resetTarget, setResetTarget] = useState<AccountInfo | null>(null);

  if (isLoading || !data) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  const accounts = [...data.accounts].sort((a, b) => Number(b.active) - Number(a.active));

  return (
    <div className="space-y-5">
      <TeamCard data={data} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{accounts.filter((item) => item.active).length} usuários ativos</p>
        <Button size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="button-new-account">
          <UserPlus className="mr-1.5 h-4 w-4" /> Novo usuário
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {accounts.map((account) => {
          const Icon = ROLES[account.role].icon;
          const names = data.objectives.filter((item) => account.objectiveIds.includes(item.id)).map((item) => item.number || item.name);
          return (
            <Card key={account.id} className={`space-y-3 p-4 ${account.active ? "" : "opacity-60"}`} data-testid={`card-account-${account.id}`}>
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted"><Icon className="h-4 w-4 text-primary" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium" data-testid={`text-account-username-${account.id}`}>{account.displayName || account.username}</p>
                  <p className="text-xs text-muted-foreground">
                    {account.username}{account.role === "EDITOR" && `, objetivos: ${names.join(", ") || "nenhum"}`}
                  </p>
                </div>
                <Badge variant={account.role === "ADMIN" ? "default" : "secondary"} className="text-[10px]">
                  {account.active ? ROLES[account.role].label : "Desativado"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(account)} data-testid={`button-edit-account-${account.id}`}>
                  <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                </Button>
                <Button size="sm" variant="outline" onClick={() => setResetTarget(account)} data-testid={`button-reset-password-${account.id}`}>
                  <KeyRound className="mr-1 h-3.5 w-3.5" /> Resetar
                </Button>
                {account.active && account.mustChangePassword === 1 && <span className="text-xs text-amber-700">Ainda com senha provisória</span>}
              </div>
            </Card>
          );
        })}
      </div>
      {editing && (
        <AccountDialog account={editing === "new" ? null : editing} data={data}
          isSelf={editing !== "new" && editing.id === user?.id} onClose={() => setEditing(null)} />
      )}
      {resetTarget && <ResetDialog account={resetTarget} onClose={() => setResetTarget(null)} />}
    </div>
  );
}
