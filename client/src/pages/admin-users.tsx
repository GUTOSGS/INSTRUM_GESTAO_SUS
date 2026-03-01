import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Loader2, KeyRound, Eye, EyeOff, ShieldCheck, User } from "lucide-react";

interface AccountInfo {
  id: number;
  username: string;
  role: string;
  mustChangePassword: number;
}

export default function AdminUsersPanel() {
  const { toast } = useToast();
  const [resetTarget, setResetTarget] = useState<AccountInfo | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  const { data: accounts, isLoading } = useQuery<AccountInfo[]>({
    queryKey: ["/api/admin/accounts"],
  });

  const resetMutation = useMutation({
    mutationFn: async ({ accountId, newPassword }: { accountId: number; newPassword: string }) => {
      const res = await apiRequest("POST", "/api/admin/reset-password", {
        accountId,
        newPassword,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Senha resetada",
        description: `A senha de ${resetTarget?.username} foi alterada com sucesso.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/accounts"] });
      setResetTarget(null);
      setNewPassword("");
      setError("");
    },
    onError: (err: Error) => {
      const msg = err.message.replace(/^\d+:\s*/, "");
      try {
        const parsed = JSON.parse(msg);
        setError(parsed.message || "Erro ao resetar senha.");
      } catch {
        setError(msg || "Erro ao resetar senha.");
      }
    },
  });

  const handleReset = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!newPassword || newPassword.length < 8) {
      setError("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (!resetTarget) return;
    resetMutation.mutate({ accountId: resetTarget.id, newPassword });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Gerencie as contas de usuários. Você pode resetar a senha de qualquer conta.
        </p>

        <div className="grid gap-2 sm:gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {accounts?.map((acc) => (
            <Card
              key={acc.id}
              className="p-3 sm:p-4 flex items-center justify-between gap-2"
              data-testid={`card-account-${acc.id}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex items-center justify-center h-8 w-8 rounded-full bg-muted shrink-0">
                  {acc.role === "ADMIN" ? (
                    <ShieldCheck className="h-4 w-4 text-primary" />
                  ) : (
                    <User className="h-4 w-4 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate" data-testid={`text-account-username-${acc.id}`}>
                    {acc.username}
                  </p>
                  <Badge
                    variant={acc.role === "ADMIN" ? "default" : "secondary"}
                    className="text-[10px]"
                  >
                    {acc.role}
                  </Badge>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setResetTarget(acc);
                  setNewPassword("");
                  setError("");
                }}
                data-testid={`button-reset-password-${acc.id}`}
              >
                <KeyRound className="h-3.5 w-3.5 mr-1" />
                Resetar
              </Button>
            </Card>
          ))}
        </div>
      </div>

      <Dialog
        open={!!resetTarget}
        onOpenChange={(open) => { if (!open) setResetTarget(null); }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle data-testid="text-reset-title">
              Resetar senha
            </DialogTitle>
            <DialogDescription>
              Definir nova senha para <strong>{resetTarget?.username}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleReset} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-new-password">Nova senha</Label>
              <div className="relative">
                <Input
                  id="reset-new-password"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  data-testid="input-reset-new-password"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full px-3"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            {error && (
              <p className="text-sm text-destructive" data-testid="text-reset-error">
                {error}
              </p>
            )}

            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setResetTarget(null)}
                data-testid="button-cancel-reset"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={resetMutation.isPending}
                data-testid="button-confirm-reset"
              >
                {resetMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                Resetar senha
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
