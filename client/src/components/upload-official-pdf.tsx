import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { queryClient } from "@/lib/queryClient";
import { uploadFile } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";

/** Envia o PDF do PMS ou da PAS de um ano e o publica na página inicial. */
export function UploadOfficialPdf({ target, label }: { target: "pms" | number; label: string }) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);

  const send = async (file: File) => {
    setSending(true);
    try {
      await uploadFile(`/api/admin/documentos-oficiais?${target === "pms" ? "tipo=pms" : `tipo=pas&ano=${target}`}`, file);
      queryClient.invalidateQueries({ queryKey: ["/api/document-links"] });
      queryClient.invalidateQueries({ queryKey: ["/api/pas-years"] });
      toast({ title: `${label} publicado`, description: "O PDF já abre na página inicial, em Documentos oficiais." });
    } catch (error) {
      toast({ title: "Não foi possível enviar o PDF", description: (error as Error).message, variant: "destructive" });
    }
    setSending(false);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void send(file);
        }}
        data-testid={`input-official-${target}`}
      />
      <Button type="button" size="sm" variant="outline" disabled={sending} onClick={() => inputRef.current?.click()} data-testid={`button-upload-official-${target}`}>
        {sending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
        Enviar PDF
      </Button>
    </>
  );
}
