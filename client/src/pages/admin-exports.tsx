import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FileDown,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Clock,
  PenLine,
  ShieldCheck,
  LockKeyhole,
} from "lucide-react";

interface AdminSummary {
  year: number;
  counts: { DRAFT: number; FINALIZED: number; REVIEWED: number };
  objectives: {
    id: number;
    directiveName: string;
    code: string;
    name: string;
    status: string;
    notes: string | null;
  }[];
}

export default function AdminExportPanel() {
  const [includeDraft, setIncludeDraft] = useState(false);
  const [mode, setMode] = useState<string>("full");
  const [period, setPeriod] = useState<string>("Q1");

  const { data, isLoading } = useQuery<AdminSummary>({
    queryKey: ["/api/admin/summary"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const handleExport = (format: "txt" | "pdf") => {
    const params = new URLSearchParams();
    params.set("includeDraft", includeDraft ? "1" : "0");
    params.set("mode", mode);
    if (mode === "period") params.set("period", period);
    window.open(`/api/admin/export/${format}?${params.toString()}`, "_blank");
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!data) {
    return <p className="text-muted-foreground">Não foi possível carregar os dados.</p>;
  }

  const draftObjs = data.objectives.filter((o) => o.status === "DRAFT");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <PenLine className="h-4 w-4 text-muted-foreground" />
            <p className="text-sm font-medium">Rascunho</p>
          </div>
          <p className="text-3xl font-bold" data-testid="text-count-draft">{data.counts.DRAFT}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <LockKeyhole className="h-4 w-4 text-blue-500" />
            <p className="text-sm font-medium">Finalizados</p>
          </div>
          <p className="text-3xl font-bold" data-testid="text-count-finalized">{data.counts.FINALIZED}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <p className="text-sm font-medium">Conferidos</p>
          </div>
          <p className="text-3xl font-bold" data-testid="text-count-reviewed">{data.counts.REVIEWED}</p>
        </Card>
      </div>

      {draftObjs.length > 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <p className="text-sm font-semibold">Objetivos ainda em rascunho ({draftObjs.length})</p>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1.5" data-testid="list-draft-objectives">
            {draftObjs.map((o) => (
              <div key={o.id} className="flex items-center gap-2 text-sm p-1.5 rounded bg-amber-50 dark:bg-amber-950/30">
                <Badge variant="outline" className="text-[10px] shrink-0">{o.code}</Badge>
                <span className="text-muted-foreground">{o.directiveName}</span>
                <span className="font-medium">{o.name}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {draftObjs.length === 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <p className="text-sm font-medium text-emerald-600">Todos os objetivos estão finalizados ou conferidos.</p>
          </div>
        </Card>
      )}

      <Card className="p-6">
        <h4 className="text-sm font-semibold mb-4">Exportar todos os objetivos</h4>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch
              id="include-draft"
              checked={includeDraft}
              onCheckedChange={setIncludeDraft}
              data-testid="switch-include-draft"
            />
            <Label htmlFor="include-draft" className="text-sm">
              Incluir rascunhos (DRAFT)
            </Label>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <Label className="text-sm w-20 shrink-0">Período:</Label>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger className="w-48" data-testid="select-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full">Completo (Q1+Q2+Q3+RAG)</SelectItem>
                <SelectItem value="period">Período específico</SelectItem>
              </SelectContent>
            </Select>
            {mode === "period" && (
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger className="w-32" data-testid="select-period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Q1">Q1</SelectItem>
                  <SelectItem value="Q2">Q2</SelectItem>
                  <SelectItem value="Q3">Q3</SelectItem>
                  <SelectItem value="RAG">RAG</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <Button onClick={() => handleExport("txt")} variant="outline" data-testid="button-admin-export-txt">
              <FileText className="h-4 w-4 mr-2" /> Exportar TXT
            </Button>
            <Button onClick={() => handleExport("pdf")} variant="outline" data-testid="button-admin-export-pdf">
              <FileDown className="h-4 w-4 mr-2" /> Exportar PDF
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
