import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BellOff, CloudUpload, LockKeyhole, Undo2 } from "lucide-react";

const hiddenKey = (userId: number) => `guiaPreenchimentoOculto:${userId}`;

/** O navegador pode bloquear o armazenamento; sem ele, a janela só abre mais vezes. */
function stored(storage: () => Storage, key: string, value?: string) {
  try {
    if (value !== undefined) storage().setItem(key, value);
    return storage().getItem(key) !== null;
  } catch {
    return false;
  }
}

const STEPS = [
  { icon: CloudUpload, title: "Tudo é salvo automaticamente", text: "O que você escreve e anexa fica gravado sozinho. O botão Salvar e fechar serve para confirmar e fechar a meta." },
  { icon: LockKeyhole, title: "Finalizar trava o objetivo inteiro", text: "Ao finalizar, todas as metas ficam travadas, com os três quadrimestres, e os resultados, justificativas e links ficam visíveis ao público. O RAG fica em outra aba e é finalizado em separado." },
  { icon: Undo2, title: "Precisa corrigir ou preencher o próximo quadrimestre?", text: "Você ou o administrador clica em Desfazer finalização, no alto da página do objetivo, e a edição volta." },
  { icon: BellOff, title: "O app não avisa ninguém por e-mail", text: "Quando finalizar, avise a equipe de planejamento por conta própria." },
];

/** Orientações de preenchimento. Abre a cada visita de quem edita, até a pessoa marcar "Não mostrar de novo". */
export function FillGuide({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, mustChangePassword } = useAuth();
  const [autoOpen, setAutoOpen] = useState(false);
  const [hide, setHide] = useState(false);
  const userId = user && user.role !== "VIEWER" && !mustChangePassword ? user.id : null;

  useEffect(() => {
    if (userId === null) return setAutoOpen(false);
    const hidden = stored(() => localStorage, hiddenKey(userId));
    setHide(hidden);
    setAutoOpen(!hidden && !stored(() => sessionStorage, hiddenKey(userId)));
  }, [userId]);

  const change = (next: boolean) => {
    if (!next && userId !== null) {
      setAutoOpen(false);
      stored(() => sessionStorage, hiddenKey(userId), "1");
      if (hide) stored(() => localStorage, hiddenKey(userId), "1");
      else try { localStorage.removeItem(hiddenKey(userId)); } catch { /* sem armazenamento */ }
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open || autoOpen} onOpenChange={change}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" onInteractOutside={(event) => event.preventDefault()} data-testid="dialog-fill-guide">
        <DialogHeader>
          <DialogTitle>Como preencher</DialogTitle>
          <DialogDescription>Leia antes de começar. Para ver de novo, clique em Ajuda.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-4">
          {STEPS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-sm text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={hide} onCheckedChange={(checked) => setHide(checked === true)} data-testid="checkbox-fill-guide-hide" />
          Não mostrar de novo neste computador
        </label>
        <Button className="h-11 w-full" onClick={() => change(false)} data-testid="button-fill-guide-ok">Entendi</Button>
      </DialogContent>
    </Dialog>
  );
}
