import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, Loader2, Save } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AdminPasYearsPanel from "./admin-pas-years";

interface OfficialDocumentLinks {
  pmsUrl: string;
}

export default function AdminDocumentLinksPanel() {
  const { toast } = useToast();
  const { data: links, isLoading } = useQuery<OfficialDocumentLinks>({
    queryKey: ["/api/document-links"],
  });
  const [pmsUrl, setPmsUrl] = useState("");

  useEffect(() => {
    setPmsUrl(links?.pmsUrl ?? "");
  }, [links]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", "/api/admin/document-links", {
        pmsUrl,
      });
      return response.json() as Promise<OfficialDocumentLinks>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-links"] });
      toast({
        title: "Links atualizados",
        description: "Os documentos oficiais já estão disponíveis na página inicial.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Não foi possível salvar os links",
        description: error.message.replace(/^\d+:\s*/, ""),
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-6">
    <Card className="max-w-3xl p-4 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary">
          <FileText className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold">Documentos oficiais</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Cole os links de compartilhamento do Google Drive. Eles ficarão visíveis para todos na página inicial.
          </p>
        </div>
      </div>

      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          saveMutation.mutate();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="pms-link">Plano Municipal de Saúde (PMS)</Label>
          <Input
            id="pms-link"
            type="url"
            inputMode="url"
            placeholder="https://drive.google.com/..."
            value={pmsUrl}
            onChange={(event) => setPmsUrl(event.target.value)}
            data-testid="input-pms-link"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-muted-foreground">Use links com permissão de visualização para os usuários.</p>
          <Button type="submit" disabled={saveMutation.isPending} data-testid="button-save-document-links">
            {saveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Salvar links
          </Button>
        </div>
      </form>

      {links?.pmsUrl && (
        <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
          <Button variant="outline" size="sm" asChild><a href={links.pmsUrl} target="_blank" rel="noreferrer">Abrir PMS <ExternalLink className="ml-1.5 h-3.5 w-3.5" /></a></Button>
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">O link de cada PAS fica no quadro "Anos da PAS", abaixo.</p>
    </Card>
    <AdminPasYearsPanel />
    </div>
  );
}