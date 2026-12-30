import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Eye, EyeOff, AlertTriangle } from "lucide-react";

interface ChangePasswordModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  forced?: boolean;
}

export function ChangePasswordModal({ open, onOpenChange, forced }: ChangePasswordModalProps) {
  const { logout } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/change-password", {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Senha alterada",
        description: "Sua senha foi atualizada com sucesso.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/me"] });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setError("");
      onOpenChange(false);
    },
    onError: (err: Error) => {
      const msg = err.message.replace(/^\d+:\s*/, "");
      try {
        const parsed = JSON.parse(msg);
        setError(parsed.message || "Erro ao alterar senha.");
      } catch {
        setError(msg || "Erro ao alterar senha.");
      }
    },
  });

  const validate = () => {
    if (!currentPassword) {
      setError("Informe a senha atual.");
      return false;
    }
    if (newPassword.length < 8) {
      setError("A nova senha deve ter pelo menos 8 caracteres.");
      return false;
    }
    if (newPassword !== confirmPassword) {
      setError("As senhas não coincidem.");
      return false;
    }
    if (newPassword === currentPassword) {
      setError("A nova senha não pode ser igual à senha atual.");
      return false;
    }
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!validate()) return;
    mutation.mutate();
  };

  const handleOpenChange = (val: boolean) => {
    if (forced && !val) return;
    onOpenChange(val);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => { if (forced) e.preventDefault(); }}
        onEscapeKeyDown={(e) => { if (forced) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle data-testid="text-change-password-title">
            Trocar senha
          </DialogTitle>
          <DialogDescription>
            {forced
              ? "Sua senha é a padrão. Troque para continuar usando o sistema."
              : "Altere sua senha de acesso."}
          </DialogDescription>
        </DialogHeader>

        {forced && (
          <div className="flex items-center gap-2 text-sm text-amber-600 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-400 rounded-md px-3 py-2" data-testid="alert-forced-change">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Sua senha é a padrão. Troque para continuar.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="current-password">Senha atual</Label>
            <div className="relative">
              <Input
                id="current-password"
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Sua senha atual"
                data-testid="input-current-password"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="!absolute right-0 top-0 h-full px-3"
                onClick={() => setShowCurrent(!showCurrent)}
                tabIndex={-1}
                data-testid="button-toggle-current"
              >
                {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-password">Nova senha</Label>
            <div className="relative">
              <Input
                id="new-password"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                data-testid="input-new-password"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="!absolute right-0 top-0 h-full px-3"
                onClick={() => setShowNew(!showNew)}
                tabIndex={-1}
                data-testid="button-toggle-new"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirmar nova senha</Label>
            <div className="relative">
              <Input
                id="confirm-password"
                type={showConfirm ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                data-testid="input-confirm-password"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="!absolute right-0 top-0 h-full px-3"
                onClick={() => setShowConfirm(!showConfirm)}
                tabIndex={-1}
                data-testid="button-toggle-confirm"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {error && (
            <p className="text-sm text-destructive" data-testid="text-password-error">
              {error}
            </p>
          )}

          <div className="flex gap-2 justify-end">
            {forced && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => logout()}
                data-testid="button-logout-forced"
              >
                Sair
              </Button>
            )}
            {!forced && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                data-testid="button-cancel-password"
              >
                Cancelar
              </Button>
            )}
            <Button
              type="submit"
              disabled={mutation.isPending}
              data-testid="button-save-password"
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
