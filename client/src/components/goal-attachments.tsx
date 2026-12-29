import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Image as ImageIcon, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { errorText, uploadFile } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";
import { FILE_ACCEPT, MAX_FILE_MB, formatFileSize, type AttachmentInfo } from "@shared/files";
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

export function GoalAttachments({ year, objectiveId, templateId, period, periodLabel, attachments, disabled }: {
  year: number;
  objectiveId: number;
  templateId: number;
  period: ResultPeriod;
  periodLabel: string;
  attachments: AttachmentInfo[];
  disabled: boolean;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState("");
  const [toDelete, setToDelete] = useState<AttachmentInfo | null>(null);
  const items = attachments.filter((item) => item.period === period);
  const refresh = () => queryClient.invalidateQueries({ queryKey: attachmentsKey(year, objectiveId) });

  const send = async (files: File[]) => {
    let sent = 0;
    for (const file of files) {
      setSending(files.length > 1 ? `Enviando ${sent + 1} de ${files.length}…` : "Enviando…");
      try {
        await uploadFile(`/api/pas-${year}/objectives/${objectiveId}/attachments?goalTemplateId=${templateId}&period=${period}`, file);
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
    <div className="space-y-2 border-t pt-3" data-testid={`attachments-${templateId}-${period}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium">Documentos e fotos do {periodLabel}</p>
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
            <Button type="button" size="sm" variant="outline" disabled={Boolean(sending)} onClick={() => inputRef.current?.click()}
              data-testid={`button-attach-${templateId}`}>
              {sending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Paperclip className="mr-1.5 h-3.5 w-3.5" />}
              {sending || "Anexar documento ou foto"}
            </Button>
          </>
        )}
      </div>
      {items.length === 0 && <p className="text-xs text-muted-foreground">Nenhum anexo neste período.</p>}
      {items.length > 0 && (
        <ul className="space-y-1">
          {items.map((item) => {
            const Icon = item.mimeType.startsWith("image/") ? ImageIcon : FileText;
            return (
              <li key={item.id} className="flex items-center gap-2 rounded border bg-background px-2 py-1.5 text-xs">
                <Icon className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <a href={`/api/anexos/${item.id}`} target="_blank" rel="noreferrer" className="block truncate font-medium text-primary underline-offset-2 hover:underline">
                    {item.fileName}
                  </a>
                  <span className="text-[11px] text-muted-foreground">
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
        <p className="text-[11px] text-muted-foreground">
          Até {MAX_FILE_MB} MB por arquivo. Não envie nada que identifique pacientes (nome, CPF, cartão SUS, rosto, prontuário).
        </p>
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
