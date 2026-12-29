import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BellOff, CloudUpload, LockKeyhole, Undo2 } from "lucide-react";

const seenKey = (userId: number) => `guiaPreenchimentoVisto:${userId}`;

const STEPS = [
  { icon: CloudUpload, title: "Tudo é salvo automaticamente", text: "O que você escreve e anexa fica gravado sozinho. O botão Salvar e fechar serve para confirmar e fechar a meta." },
  { icon: LockKeyhole, title: "Finalizar trava o objetivo inteiro", text: "Ao finalizar, todas as metas ficam travadas, com os três quadrimestres. Finalize só quando terminar de preencher." },
  { icon: Undo2, title: "Precisa corrigir ou preencher o próximo quadrimestre?", text: "Você ou o administrador clica em Desfazer finalização, no alto da página do objetivo, e a edição volta." },
  { icon: BellOff, title: "O app não avisa ninguém por e-mail", text: "Quando finalizar, avise a equipe de planejamento por conta própria." },
];

/** Orientações de preenchimento. Abre sozinha no primeiro acesso de quem edita, uma vez por navegador. */
export function FillGuide({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, mustChangePassword } = useAuth();
  const [firstAccess, setFirstAccess] = useState(false);
  const userId = user && user.role !== "VIEWER" && !mustChangePassword ? user.id : null;

  useEffect(() => {
    let seen = false;
    try {
      seen = userId !== null && localStorage.getItem(seenKey(userId)) !== null;
    } catch {
      // Navegador sem armazenamento: a janela abre a cada acesso.
    }
    setFirstAccess(userId !== null && !seen);
  }, [userId]);

  const change = (next: boolean) => {
    if (!next) {
      setFirstAccess(false);
      try {
        if (userId !== null) localStorage.setItem(seenKey(userId), "1");
      } catch {
        // Sem armazenamento, só fecha.
      }
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open || firstAccess} onOpenChange={change}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid="dialog-fill-guide">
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
        <Button className="h-11 w-full" onClick={() => change(false)} data-testid="button-fill-guide-ok">Entendi</Button>
      </DialogContent>
    </Dialog>
  );
}
