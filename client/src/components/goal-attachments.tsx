import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { errorText, uploadFile } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";
import { FILE_ACCEPT, MAX_FILES_PER_PERIOD, MAX_FILE_MB, formatFileSize, type AttachmentInfo, type AttachmentLimits } from "@shared/files";
import type { ResultPeriod } from "@shared/schema";

const attachmentsKey = (year: number, objectiveId: number) => [`/api/pas-${year}/objectives/${objectiveId}/attachments`];

/** Anexos de uma meta. A lista do objetivo é buscada uma vez só e dividida entre as metas. */
export function useGoalAttachments(year: number | null, objectiveId: number, templateId: number) {
  const { user } = useAuth();
  const { data } = useQuery<AttachmentInfo[]>({
    queryKey: attachmentsKey(year ?? 0, objectiveId),
    enabled: year !== null && Boolean(user),
  });
  return (data ?? []).filter((item) => item.goalTemplateId === templateId);
}

export function GoalAttachments({ year, objectiveId, templateId, period, periodLabel, attachments, linkFieldId, disabled }: {
  year: number;
  objectiveId: number;
  templateId: number;
  period: ResultPeriod;
  periodLabel: string;
  attachments: AttachmentInfo[];
  /** Campo "Evidências / links" do mesmo período. */
  linkFieldId: string;
  disabled: boolean;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState("");
  const [toDelete, setToDelete] = useState<AttachmentInfo | null>(null);
  const { data: limits } = useQuery<AttachmentLimits>({ queryKey: ["/api/anexos-limites"] });
  const maxFileMb = limits?.maxFileMb ?? MAX_FILE_MB;
  const items = attachments.filter((item) => item.period === period);
  const remaining = Math.max(0, MAX_FILES_PER_PERIOD - items.length);
  const refresh = () => queryClient.invalidateQueries({ queryKey: attachmentsKey(year, objectiveId) });

  const send = async (files: File[]) => {
    if (files.length > remaining) {
      toast({
        title: `Cabem mais ${remaining} ${remaining === 1 ? "arquivo" : "arquivos"} neste período`,
        description: `O limite é de ${MAX_FILES_PER_PERIOD} por meta e período. Você escolheu ${files.length}; nenhum foi enviado.`,
        variant: "destructive",
      });
      return;
    }
    let sent = 0;
    for (const file of files) {
      const label = files.length > 1 ? `Enviando ${sent + 1} de ${files.length}` : "Enviando";
      setSending(`${label}…`);
      try {
        await uploadFile(`/api/pas-${year}/objectives/${objectiveId}/attachments?goalTemplateId=${templateId}&period=${period}`, file, {
          ...limits, onProgress: (percent) => setSending(`${label}: ${percent}%`),
        });
        sent++;
      } catch (error) {
        toast({ title: `Não foi possível anexar ${file.name}`, description: (error as Error).message, variant: "destructive" });
        break;
      }
    }
    setSending("");
    if (sent) {
      refresh();
      toast({ title: sent === 1 ? "Anexo salvo" : `${sent} anexos salvos` });
    }
  };

  const remove = async (item: AttachmentInfo) => {
    try {
      await apiRequest("DELETE", `/api/anexos/${item.id}`);
      toast({ title: "Anexo excluído" });
    } catch (error) {
      toast({ title: "Não foi possível excluir", description: errorText(error as Error), variant: "destructive" });
    }
    refresh();
  };

  return (
    <div className="space-y-3 rounded-lg border-2 border-primary/50 bg-primary/10 p-4" data-testid={`attachments-${templateId}-${period}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-base font-bold text-primary">
          <Paperclip className="h-5 w-5 shrink-0" />
          <span>
          Documentos e fotos do {periodLabel}{" "}
          <span className="font-normal text-muted-foreground">({items.length} de {MAX_FILES_PER_PERIOD})</span>
          </span>
        </p>
        {!disabled && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={FILE_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length) void send(files);
              }}
              data-testid={`input-file-${templateId}`}
            />
            <Button type="button" size="sm" disabled={Boolean(sending) || remaining === 0} onClick={() => inputRef.current?.click()}
              data-testid={`button-attach-${templateId}`}>
              {sending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Paperclip className="mr-1.5 h-3.5 w-3.5" />}
              {sending || "Anexar documentos ou fotos"}
            </Button>
          </>
        )}
      </div>
      {!disabled && (
        <div className="rounded-md border border-primary/40 bg-background p-3" data-testid={`notice-attachments-${templateId}`}>
          <p className="text-base font-bold uppercase text-primary">Anexar apenas o essencial</p>
          <p className="text-sm">
            <strong>Dê preferência a enviar o link</strong> do documento (Drive, SEI, portal).{" "}
            <button type="button" className="font-semibold text-primary underline underline-offset-2" data-testid={`button-paste-link-${templateId}`}
              onClick={() => document.getElementById(linkFieldId)?.focus()}>
              Colar link no campo "Evidências / links"
            </button>
          </p>
          <p className="mt-2 text-sm">
            <strong>Confira se o link abre para outras pessoas</strong>, principalmente os do Google Drive: abra-o em uma janela anônima.
            Se pedir acesso, no Drive use <strong>Compartilhar</strong> e, em <strong>Acesso geral</strong>, escolha{" "}
            <strong>Qualquer pessoa com o link</strong>, como <strong>Leitor</strong>.
          </p>
        </div>
      )}
      {items.length === 0 && <p className="text-sm font-medium">Nenhum anexo neste período.</p>}
      {items.length > 0 && (
        <ul className="space-y-1">
          {items.map((item) => {
            const Icon = item.mimeType.startsWith("image/") ? ImageIcon : FileText;
            return (
              <li key={item.id} className="flex items-center gap-2 rounded border bg-background px-3 py-2 text-sm">
                <Icon className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <a href={`/api/anexos/${item.id}`} target="_blank" rel="noreferrer" className="block truncate font-medium text-primary underline-offset-2 hover:underline">
                    {item.fileName}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {formatFileSize(item.sizeBytes)}, enviado {item.uploadedBy ? `por ${item.uploadedBy} ` : ""}em {new Date(item.createdAt).toLocaleDateString("pt-BR")}
                  </span>
                </div>
                {!disabled && (
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => setToDelete(item)}
                    aria-label={`Excluir ${item.fileName}`} data-testid={`button-delete-attachment-${item.id}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!disabled && (
        <div className="space-y-2 text-sm">
          <p>
            Até <strong>{MAX_FILES_PER_PERIOD} arquivos</strong> por período, de até <strong>{maxFileMb} MB</strong> cada. Você pode escolher vários de uma vez.
          </p>
          <p className="flex items-start gap-2 rounded-md border border-amber-400 bg-amber-50 p-2 font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Não envie arquivo nem link que identifique pacientes (nome, CPF, cartão SUS, rosto, prontuário).
          </p>
        </div>
      )}
      <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => { if (!open) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este anexo?</AlertDialogTitle>
            <AlertDialogDescription>{toDelete?.fileName} será apagado e não poderá ser recuperado.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (toDelete) void remove(toDelete); }} data-testid="button-confirm-delete-attachment">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
