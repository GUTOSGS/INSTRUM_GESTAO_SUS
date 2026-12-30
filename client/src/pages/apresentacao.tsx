import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { embedPhotos } from "@/lib/embed-photos";
import { currentPasYear, usePasYears } from "@/lib/pas-years";

type Period = "Q1" | "Q2" | "Q3" | "RAG";
interface PeriodStatus {
  period: Period;
  total: number;
  finalized: number;
  delivered: boolean;
  pending: Array<{ id: number; label: string; name: string }>;
  photos: number;
  draftPhotos: number;
  financeBimester: number | null;
}

const PERIODS: Array<{ value: Period; label: string; hint: string }> = [
  { value: "Q1", label: "RDQA 1", hint: "janeiro a abril" },
  { value: "Q2", label: "RDQA 2", hint: "maio a agosto" },
  { value: "Q3", label: "RDQA 3", hint: "setembro a dezembro" },
  { value: "RAG", label: "RAG", hint: "resultado do ano" },
];

function Option({ id, checked, onChange, label, hint }: {
  id: string; checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} className="mt-0.5" data-testid={`check-${id}`} />
      <Label htmlFor={id} className="cursor-pointer text-sm leading-snug">
        {label}
        {hint && <span className="block font-normal text-muted-foreground">{hint}</span>}
      </Label>
    </div>
  );
}

export default function ApresentacaoPage() {
  const [, navigate] = useLocation();
  const { seesHistory: allowed, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const { data: pasYears } = usePasYears();
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const [chosenYear, setYear] = useState<number | null>(Number(params.get("ano")) || null);
  const year = chosenYear ?? currentPasYear(pasYears);
  const [chosenPeriod, setPeriod] = useState<Period | null>(
    PERIODS.find((item) => item.value === params.get("periodo"))?.value ?? null);
  const [situation, setSituation] = useState(true);
  const [justifications, setJustifications] = useState(true);
  const [photos, setPhotos] = useState(true);
  const [finance, setFinance] = useState(true);
  const [drafts, setDrafts] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, error } = useQuery<PeriodStatus[]>({
    queryKey: [`/api/pas-${year}/apresentacao/situacao`],
    enabled: allowed && year !== null,
    staleTime: 0,
  });
  // Sem escolha, abre no relatório mais recente que já tem o que mostrar.
  const latest = [...(data ?? [])].reverse().find((item) => item.finalized > 0 || item.delivered);
  const period = chosenPeriod ?? latest?.period ?? "Q1";
  const status = data?.find((item) => item.period === period);

  if (authLoading) return <div className="mx-auto max-w-3xl p-4"><Skeleton className="h-64 w-full" /></div>;
  if (!allowed) {
    return (
      <div className="mx-auto max-w-3xl p-4">
        <Card className="p-6 text-sm" data-testid="presentation-denied">
          A apresentação do Conselho é gerada pela administração e pelo Secretário de Saúde. Entre com um desses acessos.
        </Card>
      </div>
    );
  }

  const flag = (value: boolean) => (value ? "1" : "0");
  const url = `/api/pas-${year}/apresentacao?periodo=${period}&situacao=${flag(situation)}&justificativas=${flag(justifications)}&fotos=${flag(photos)}&financeiro=${flag(finance)}&rascunhos=${flag(drafts)}`;
  const label = PERIODS.find((item) => item.value === period)!.label;
  const empty = Boolean(status) && status!.finalized === 0 && !status!.delivered && !drafts;
  const usablePhotos = status ? (drafts ? status.photos : status.photos - status.draftPhotos) : 0;

  const download = async () => {
    setDownloading(true);
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.message || "Não foi possível gerar o arquivo.");
      const { html, failed } = await embedPhotos(await response.text());
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
      link.download = `apresentacao_conselho_${label.toLowerCase().replace(" ", "")}_${year}.html`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      toast({
        title: "Apresentação baixada",
        description: failed
          ? `${failed} foto(s) não puderam ser incluídas. Gere de novo ou confira os anexos.`
          : "O arquivo abre em qualquer navegador, sem login.",
        variant: failed ? "destructive" : "default",
      });
    } catch (e) {
      toast({ title: "A apresentação não foi baixada", description: (e as Error).message, variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={() => navigate("/")}>
          <ArrowLeft className="mr-1 h-4 w-4" /> Início
        </Button>
        <h2 className="text-xl font-semibold">Apresentação do Conselho</h2>
        <p className="text-sm text-muted-foreground">
          Monta os slides do RDQA ou do RAG com o que os responsáveis preencheram no app.
        </p>
      </div>

      <Card className="space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <Label htmlFor="ano" className="text-sm">PAS</Label>
          <Select value={year === null ? "" : String(year)} onValueChange={(value) => setYear(Number(value))}>
            <SelectTrigger id="ano" className="w-32" data-testid="select-presentation-year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(pasYears ?? []).map((item) => <SelectItem key={item.year} value={String(item.year)}>{item.year}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Relatório">
          {PERIODS.map((item) => (
            <Button
              key={item.value}
              variant={item.value === period ? "default" : "outline"}
              aria-pressed={item.value === period}
              className="h-auto min-h-14 flex-col gap-0 whitespace-normal"
              onClick={() => setPeriod(item.value)}
              data-testid={`button-period-${item.value}`}
            >
              <span>{item.label}</span>
              <span className="text-xs font-normal opacity-80">{item.hint}</span>
            </Button>
          ))}
        </div>

        {isLoading && <Skeleton className="h-16 w-full" />}
        {error && <p className="text-sm text-destructive">Não foi possível conferir o preenchimento: {(error as Error).message}</p>}
        {status && (
          <div className="rounded-lg border p-3 text-sm" data-testid="presentation-status">
            <p className="flex items-center gap-2 font-medium">
              {status.pending.length === 0
                ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />}
              {status.finalized} de {status.total} objetivos com o {label} finalizado no app
            </p>
            {status.pending.length > 0 && status.delivered && (
              <p className="mt-1 text-muted-foreground">
                O {label} já foi entregue no DigiSUS: nos objetivos não finalizados entram os valores entregues. O que foi
                alterado depois só entra se você incluir os rascunhos.
              </p>
            )}
            {status.pending.length > 0 && !status.delivered && (
              <p className="mt-1 text-muted-foreground">
                Os não finalizados saem como “Em preenchimento”, a menos que você inclua os rascunhos.
              </p>
            )}
            {status.pending.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-primary">Ver os objetivos não finalizados</summary>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {status.pending.map((item) => <li key={item.id}>{item.label} {item.name}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
      </Card>

      <Card className="space-y-4 p-4 sm:p-6">
        <h3 className="text-sm font-semibold">O que incluir</h3>
        <Option id="situacao" checked={situation} onChange={setSituation} label="Mostrar situação das metas"
          hint="Atingida, não atingida e as demais. Na apresentação, a tecla S também mostra ou esconde." />
        <Option id="justificativas" checked={justifications} onChange={setJustifications} label="Slides com justificativas, ações, pendências e observações" />
        <Option id="fotos" checked={photos} onChange={setPhotos} label="Fotos anexadas às metas"
          hint={status ? `${usablePhotos === 0 ? "Nenhuma foto disponível" : usablePhotos === 1 ? "1 foto disponível" : `${usablePhotos} fotos disponíveis`}${!drafts && status.draftPhotos ? ` (${status.draftPhotos} em objetivos não finalizados)` : ""}. Entram até 6 por objetivo. Confira se alguma identifica pacientes.` : undefined} />
        <Option id="financeiro" checked={finance} onChange={setFinance} label="Slides financeiros (SIOPS)"
          hint={status ? (status.financeBimester ? `Dados até o ${status.financeBimester}º bimestre de ${year}.` : "Ainda não há dados do SIOPS para este período: os slides não entram.") : undefined} />
        <Option id="rascunhos" checked={drafts} onChange={setDrafts} label="Incluir o que ainda está em rascunho"
          hint="Serve para conferir antes da reunião. Os slides saem marcados como prévia." />
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row">
        {empty || !status ? (
          <Button className="h-11" disabled><ExternalLink className="mr-2 h-4 w-4" /> Abrir apresentação</Button>
        ) : (
          <Button className="h-11" asChild>
            <a href={url} target="_blank" rel="noopener" data-testid="link-open-presentation"><ExternalLink className="mr-2 h-4 w-4" /> Abrir apresentação</a>
          </Button>
        )}
        <Button className="h-11" variant="outline" onClick={download} disabled={empty || !status || downloading} data-testid="button-download-presentation">
          {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
          {downloading ? "Preparando o arquivo…" : "Baixar arquivo (HTML)"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {empty
          ? `Nenhum objetivo finalizou o ${label} de ${year}. Para ver uma prévia, inclua os rascunhos.`
          : "Para ter em PDF, abra a apresentação e use o botão PDF. O arquivo baixado funciona sem login e sem internet: leve-o num pen drive para a reunião."}
      </p>
    </div>
  );
}
