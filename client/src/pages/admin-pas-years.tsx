import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarPlus, CalendarRange, ExternalLink, Loader2, Save, Star } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { usePasYears, type PasYearInfo } from "@/lib/pas-years";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NO_COPY = "none";

function errorText(error: Error) {
  const raw = error.message.replace(/^\d+:\s*/, "");
  try {
    return (JSON.parse(raw) as { message?: string }).message || raw;
  } catch {
    return raw;
  }
}

function refreshPasYears() {
  queryClient.invalidateQueries({ queryKey: ["/api/pas-years"] });
}

function PasYearRow({ item }: { item: PasYearInfo }) {
  const { toast } = useToast();
  const [documentUrl, setDocumentUrl] = useState(item.documentUrl);
  useEffect(() => setDocumentUrl(item.documentUrl), [item.documentUrl]);

  const update = useMutation({
    mutationFn: async (body: { isCurrent?: boolean; documentUrl?: string }) =>
      (await apiRequest("PATCH", `/api/admin/pas-years/${item.year}`, body)).json(),
    onSuccess: (_data, body) => {
      refreshPasYears();
      toast({
        title: body.isCurrent ? `PAS ${item.year} é o foco atual` : "Link salvo",
        description: body.isCurrent ? "A página inicial passa a abrir nesta PAS." : undefined,
      });
    },
    onError: (error: Error) =>
      toast({ title: "Não foi possível salvar", description: errorText(error), variant: "destructive" }),
  });

  return (
    <div className="rounded-lg border p-3 space-y-3" data-testid={`pas-year-${item.year}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold">PAS {item.year}</span>
          <span className="text-xs text-muted-foreground">Plano {item.planCycle.replace("-", "–")}</span>
          {item.isCurrent && <Badge className="h-5 text-[10px]">Foco atual</Badge>}
        </div>
        {!item.isCurrent && (
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() => update.mutate({ isCurrent: true })}
            data-testid={`button-set-current-${item.year}`}
          >
            <Star className="mr-1.5 h-3.5 w-3.5" /> Tornar foco atual
          </Button>
        )}
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate({ documentUrl });
        }}
      >
        <div className="flex-1 space-y-1">
          <Label htmlFor={`pas-link-${item.year}`} className="text-xs">Link do documento da PAS {item.year}</Label>
          <Input
            id={`pas-link-${item.year}`}
            type="url"
            inputMode="url"
            placeholder="https://drive.google.com/..."
            value={documentUrl}
            onChange={(event) => setDocumentUrl(event.target.value)}
            data-testid={`input-pas-link-${item.year}`}
          />
        </div>
        <div className="flex gap-2">
          {item.documentUrl && (
            <Button type="button" size="sm" variant="ghost" asChild>
              <a href={item.documentUrl} target="_blank" rel="noreferrer">Abrir <ExternalLink className="ml-1 h-3.5 w-3.5" /></a>
            </Button>
          )}
          <Button type="submit" size="sm" disabled={update.isPending || documentUrl === item.documentUrl} data-testid={`button-save-pas-link-${item.year}`}>
            <Save className="mr-1.5 h-3.5 w-3.5" /> Salvar link
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Cadastro dos anos da PAS: criar o ano seguinte, escolher o foco atual e o link do documento. */
export default function AdminPasYearsPanel() {
  const { toast } = useToast();
  const { data: years, isLoading } = usePasYears();
  const lastYear = years && years.length ? years[years.length - 1].year : new Date().getFullYear();
  const [newYear, setNewYear] = useState("");
  const [copyFrom, setCopyFrom] = useState<string>(NO_COPY);

  useEffect(() => {
    if (!years) return;
    setNewYear(String(lastYear + 1));
    setCopyFrom(years.length ? String(lastYear) : NO_COPY);
  }, [years, lastYear]);

  const create = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/admin/pas-years", {
        year: Number(newYear),
        copyFromYear: copyFrom === NO_COPY ? null : Number(copyFrom),
      })).json() as Promise<PasYearInfo & { copied: { directives: number; objectives: number; goals: number; permissions: number } }>,
    onSuccess: (created) => {
      refreshPasYears();
      toast({
        title: `PAS ${created.year} cadastrada`,
        description: created.copied.goals
          ? `Copiadas ${created.copied.goals} metas em ${created.copied.objectives} objetivos, com as mesmas permissões. Confira as metas anuais.`
          : "Ano criado sem metas. Carregue as metas antes de liberar o preenchimento.",
      });
    },
    onError: (error: Error) =>
      toast({ title: "Não foi possível cadastrar", description: errorText(error), variant: "destructive" }),
  });

  if (isLoading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <Card className="max-w-3xl p-4 sm:p-6" data-testid="panel-pas-years">
      <div className="mb-5 flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary">
          <CalendarRange className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold">Anos da PAS</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Cada Programação Anual de Saúde é um cadastro. Para abrir um ano novo, crie-o aqui copiando o ano anterior:
            vêm as diretrizes, objetivos, metas e permissões, sem os resultados.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {(years ?? []).map((item) => <PasYearRow key={item.year} item={item} />)}
        {years?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma PAS cadastrada ainda.</p>}
      </div>

      <form
        className="mt-5 space-y-3 border-t pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <p className="text-sm font-medium flex items-center gap-1.5"><CalendarPlus className="h-4 w-4" /> Cadastrar novo ano</p>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="new-pas-year" className="text-xs">Ano</Label>
            <Input
              id="new-pas-year"
              type="number"
              inputMode="numeric"
              min={2020}
              max={2099}
              value={newYear}
              onChange={(event) => setNewYear(event.target.value)}
              data-testid="input-new-pas-year"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Copiar metas de</Label>
            <Select value={copyFrom} onValueChange={setCopyFrom}>
              <SelectTrigger data-testid="select-copy-from"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(years ?? []).slice().reverse().map((item) => (
                  <SelectItem key={item.year} value={String(item.year)}>PAS {item.year}</SelectItem>
                ))}
                <SelectItem value={NO_COPY}>Não copiar (ano vazio)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={create.isPending || !/^\d{4}$/.test(newYear)} data-testid="button-create-pas-year">
            {create.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarPlus className="mr-2 h-4 w-4" />}
            Cadastrar PAS {/^\d{4}$/.test(newYear) ? newYear : ""}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          O novo ano não vira foco atual sozinho: quando o preenchimento começar, use "Tornar foco atual".
        </p>
      </form>
    </Card>
  );
}
