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
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  CheckCircle2,
  PenLine,
  ShieldCheck,
  LockKeyhole,
  Info,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePasYears } from "@/lib/pas-years";

interface AdminSummary {
  year: number;
  counts: { DRAFT: number; FINALIZED: number; REVIEWED: number };
  objectives: {
    id: number;
    directiveName: string;
    code: string;
    name: string;
    status: string;
    ragStatus: string;
    notes: string | null;
  }[];
}

export default function AdminExportPanel({ year }: { year: number }) {
  const { data: pasYears } = usePasYears();
  const [includeDraft, setIncludeDraft] = useState(false);
  const [mode, setMode] = useState<string>("full");
  const [period, setPeriod] = useState<string>("Q1");
  const [archivedYear, setArchivedYear] = useState<string>(String(year));
  const { toast } = useToast();

  const { data, isLoading } = useQuery<AdminSummary>({
    queryKey: [`/api/admin/summary?year=${year}`],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const handleExport = (format: "txt" | "pdf" | "xlsx") => {
    const params = new URLSearchParams();
    params.set("year", String(year));
    params.set("includeDraft", includeDraft ? "1" : "0");
    params.set("mode", mode);
    if (mode === "period") params.set("period", period);
    window.open(`/api/admin/export/${format}?${params.toString()}`, "_blank");
    toast({
      title: "Exportação iniciada",
      description: "O arquivo será baixado pelo navegador.",
    });
  };

  const handleArchivedExport = (format: "txt" | "pdf" | "xlsx") => {
    window.open(`/api/admin/export/archived/${format}?year=${archivedYear}`, "_blank");
    toast({
      title: "Exportação histórica iniciada",
      description: "O arquivo preservado será baixado pelo navegador.",
    });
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
    return (
      <p className="text-muted-foreground">
        Não foi possível carregar os dados.
      </p>
    );
  }

  const draftObjs = data.objectives.filter((o) => o.status === "DRAFT");

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card className="p-4 sm:p-6" data-testid="card-quarterly-action-report">
        <h3 className="font-semibold">Relatório integral de ações — Q1 e Q2 (todas as PAS cadastradas)</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Inclui todas as ações atuais de cada PAS cadastrada, mesmo sem preenchimento, e todas as versões arquivadas
          que tenham resultado em Q1 ou Q2. A planilha separa os preenchimentos do inventário de ações
          atuais e mostra a contagem por ano. Não aplica filtros de rascunho ou período.
        </p>
        <Button
          className="mt-4 h-11"
          onClick={() => window.open("/api/admin/export/quarterly-actions/xlsx", "_blank")}
          data-testid="button-export-quarterly-actions-xlsx"
        >
          <FileSpreadsheet className="h-4 w-4 mr-2" /> Baixar relatório integral em Excel
        </Button>
      </Card>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-2">
            <PenLine className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-muted-foreground" />
            <p className="text-xs sm:text-sm font-medium">Rascunho</p>
          </div>
          <p
            className="text-2xl sm:text-3xl font-bold"
            data-testid="text-count-draft"
          >
            {data.counts.DRAFT}
          </p>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-2">
            <LockKeyhole className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-blue-500" />
            <p className="text-xs sm:text-sm font-medium">Finalizados</p>
          </div>
          <p
            className="text-2xl sm:text-3xl font-bold"
            data-testid="text-count-finalized"
          >
            {data.counts.FINALIZED}
          </p>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-2">
            <ShieldCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500" />
            <p className="text-xs sm:text-sm font-medium">Conferidos</p>
          </div>
          <p
            className="text-2xl sm:text-3xl font-bold"
            data-testid="text-count-reviewed"
          >
            {data.counts.REVIEWED}
          </p>
        </Card>
      </div>

      {year >= 2026 && (
        <p className="text-sm text-muted-foreground" data-testid="text-rag-count">
          RAG {year}: {data.objectives.filter((o) => o.ragStatus !== "DRAFT").length} de {data.objectives.length} objetivos finalizados ou conferidos.
          Sem marcar a inclusão de rascunhos, o RAG não finalizado sai em branco.
        </p>
      )}

      {draftObjs.length > 0 && (
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <p className="text-sm font-semibold">
              Objetivos ainda em rascunho ({draftObjs.length})
            </p>
          </div>
          <div
            className="max-h-48 overflow-y-auto space-y-1.5"
            data-testid="list-draft-objectives"
          >
            {draftObjs.map((o) => (
              <div
                key={o.id}
                className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm p-1.5 rounded bg-amber-50 dark:bg-amber-950/30"
              >
                <Badge variant="outline" className="text-[10px] shrink-0">
                  {o.code}
                </Badge>
                <span className="text-muted-foreground hidden sm:inline">
                  {o.directiveName}
                </span>
                <span className="font-medium truncate">{o.name}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {draftObjs.length === 0 && (
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <p className="text-sm font-medium text-emerald-600">
              Todos os objetivos estão finalizados ou conferidos.
            </p>
          </div>
        </Card>
      )}

      <Card className="p-4 sm:p-6">
        <h4 className="text-sm font-semibold mb-4">
          Exportar todos os objetivos
        </h4>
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

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3">
            <Label className="text-sm shrink-0">Período:</Label>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger className="w-full sm:w-48" data-testid="select-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full">Completo (Q1+Q2+Q3+RAG)</SelectItem>
                <SelectItem value="period">Período específico</SelectItem>
              </SelectContent>
            </Select>
            {mode === "period" && (
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger
                  className="w-full sm:w-32"
                  data-testid="select-period"
                >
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

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 pt-2">
            <Button
              onClick={() => handleExport("txt")}
              variant="outline"
              className="h-12 sm:h-9"
              data-testid="button-admin-export-txt"
            >
              <FileText className="h-4 w-4 mr-2" /> Exportar TXT
            </Button>
            <Button
              onClick={() => handleExport("pdf")}
              variant="outline"
              className="h-12 sm:h-9"
              data-testid="button-admin-export-pdf"
            >
              <FileDown className="h-4 w-4 mr-2" /> Exportar PDF
            </Button>
            <Button
              onClick={() => handleExport("xlsx")}
              variant="outline"
              className="h-12 sm:h-9"
              data-testid="button-admin-export-xlsx"
            >
              <FileSpreadsheet className="h-4 w-4 mr-2" /> Exportar Excel
            </Button>
          </div>

          <div className="flex items-start gap-2 text-xs text-muted-foreground pt-1 sm:hidden">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>O arquivo será baixado pelo navegador.</span>
          </div>
        </div>
      </Card>

      <Card className="p-4 sm:p-6" data-testid="card-archived-exports">
        <h4 className="text-sm font-semibold mb-1">Exportar resultados históricos preservados</h4>
        <p className="mb-4 text-sm text-muted-foreground">
          Inclui os resultados recuperados da PAS 2026 e metas substituídas que já haviam recebido preenchimentos em Q1, Q2, Q3 ou RAG.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="archived-export-year">Ciclo histórico</Label>
            <Select value={archivedYear} onValueChange={setArchivedYear}>
              <SelectTrigger id="archived-export-year" className="h-11 w-full sm:w-56" data-testid="select-archived-export-year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os ciclos</SelectItem>
                <SelectItem value="2025">Ciclo 2021–2025</SelectItem>
                {(pasYears ?? []).map((item) => (
                  <SelectItem key={item.year} value={String(item.year)}>PAS {item.year}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={() => handleArchivedExport("txt")}
            variant="outline"
            className="h-11"
            data-testid="button-admin-export-archived-txt"
          >
            <FileText className="h-4 w-4 mr-2" /> Histórico TXT
          </Button>
          <Button
            onClick={() => handleArchivedExport("pdf")}
            variant="outline"
            className="h-11"
            data-testid="button-admin-export-archived-pdf"
          >
            <FileDown className="h-4 w-4 mr-2" /> Histórico PDF
          </Button>
          <Button
            onClick={() => handleArchivedExport("xlsx")}
            variant="outline"
            className="h-11"
            data-testid="button-admin-export-archived-xlsx"
          >
            <FileSpreadsheet className="h-4 w-4 mr-2" /> Histórico Excel
          </Button>
        </div>
      </Card>
    </div>
  );
}
