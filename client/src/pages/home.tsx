import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { canEditAll } from "@shared/schema";
import { useAuth } from "@/lib/auth";
import { LoginModal } from "@/components/login-modal";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronRight,
  Target,
  ClipboardList,
  Lock,
  PenLine,
  Eye,
  Stethoscope,
  Building2,
  Pill,
  Search,
  Settings2,
  FileDown,
  SearchIcon,
  Users,
  ShieldCheck,
  HeartPulse,
  Brain,
  Activity,
  Ambulance,
  HeartHandshake,
  ClipboardCheck,
  FileHeart,
  Cross,
  Hospital,
  Syringe,
  HandHeart,
  Microscope,
  Leaf,
  Accessibility,
  BadgePlus,
  ChartNoAxesCombined,
  Landmark,
  Megaphone,
  BookOpenCheck,
  ExternalLink,
  FileText,
  Archive,
  BarChart3,
  Presentation,
} from "lucide-react";
import AdminExportPanel from "./admin-exports";
import AdminUsersPanel from "./admin-users";
import AdminDocumentLinksPanel from "./admin-document-links";
import AdminArchivedGoalsPanel from "./admin-archived-goals";
import { Introducao } from "@/components/introducao";
import prefeituraLogoPath from "@assets/PREF_VARGINHA_1787275606725.jpeg";
import cuidaMaisLogoPath from "@assets/CUIDA_MAIS_VARG_1787275606725.png";
import semusOfficialLogoPath from "@assets/LOGO-OFICIAL-COLORIDA-004455FF_1787275790014.png";
import { usePasYears, currentPasYear, isRagTab, pasObjectivePath } from "@/lib/pas-years";

interface ObjectiveWithPerm {
  id: number;
  directiveId: number;
  code: string;
  name: string;
  canEdit: boolean;
}

interface DirectiveWithObjectives {
  id: number;
  name: string;
  slug: string;
  objectives: ObjectiveWithPerm[];
}

interface OfficialDocumentLinks {
  pmsUrl: string;
}

const directiveIcons: Record<string, typeof Stethoscope> = {
  "atencao-basica": Stethoscope,
  "media-alta-complexidade": Building2,
  "assistencia-farmaceutica": Pill,
  "vigilancia-saude": Search,
  "administracao-geral": Settings2,
  "vigilancia-sanitaria": ShieldCheck,
};

const directiveColors: Record<string, string> = {
  "atencao-basica": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
  "media-alta-complexidade": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
  "assistencia-farmaceutica": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
  "vigilancia-saude": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
  "administracao-geral": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
  "vigilancia-sanitaria": "bg-[#004552]/10 text-[#004552] dark:text-[#63c8d3]",
};

const directiveIconBg: Record<string, string> = {
  "atencao-basica": "bg-[#004552]",
  "media-alta-complexidade": "bg-[#004552]",
  "assistencia-farmaceutica": "bg-[#004552]",
  "vigilancia-saude": "bg-[#004552]",
  "administracao-geral": "bg-[#004552]",
  "vigilancia-sanitaria": "bg-[#004552]",
};

const objectiveIcons = [
  HeartPulse, Brain, Activity, Ambulance, HeartHandshake, ClipboardCheck,
  FileHeart, Cross, Hospital, Search, Syringe, HandHeart, Microscope,
  Leaf, Accessibility, BadgePlus, ChartNoAxesCombined, Landmark, Megaphone,
  BookOpenCheck,
];

export default function Home() {
  const { user, isAdmin, seesHistory } = useAuth();
  const [, navigate] = useLocation();
  const [loginOpen, setLoginOpen] = useState(false);
  const [pendingObjectiveId, setPendingObjectiveId] = useState<number | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTab, setActiveTab] = useState("objetivos");
  // Exportações: administração e Secretário. Usuários e Documentos: só administração.
  const exportsAll = canEditAll(user?.role);
  const activeTab = isAdmin || selectedTab === "arquivadas" || (exportsAll && selectedTab === "exportacoes") ? selectedTab : "objetivos";
  const { data: pasYears, isLoading: pasYearsLoading } = usePasYears();
  const focusYear = currentPasYear(pasYears);
  // "rdqa" = ciclo histórico 2021–2025; número = ano da PAS aberta.
  // Só administração, Secretário e Auditoria veem o histórico; o servidor aplica a mesma regra.
  const [selectedCycle, setActiveCycle] = useState<"rdqa" | number | null>(null);
  const chosenCycle = selectedCycle === "rdqa" && !seesHistory ? null : selectedCycle;
  const activeCycle: "rdqa" | number | null = chosenCycle ?? focusYear ?? (pasYearsLoading || !seesHistory ? null : "rdqa");
  const [showRag, setShowRag] = useState(() => isRagTab(window.location.search));
  const activePas = typeof activeCycle === "number" ? pasYears?.find((item) => item.year === activeCycle) : undefined;
  const planCycles = useMemo(
    () => Array.from(new Set((pasYears ?? []).map((item) => item.planCycle))),
    [pasYears]
  );
  const planningCycle = activeCycle === "rdqa" ? "2021-2025" : activePas?.planCycle ?? planCycles[0] ?? "2021-2025";
  const cycleYears = (pasYears ?? []).filter((item) => item.planCycle === planningCycle);
  const cycleLabel = (cycle: string) => `Ciclo ${cycle.replace("-", "–")}`;

  const { data: tree, isLoading } = useQuery<DirectiveWithObjectives[]>({
    queryKey: ["/api/directives"],
    enabled: seesHistory,
  });
  const { data: pasTree, isLoading: pasLoading } = useQuery<DirectiveWithObjectives[]>({
    queryKey: [`/api/pas-${activeCycle}/directives`],
    enabled: typeof activeCycle === "number",
  });
  const { data: documentLinks } = useQuery<OfficialDocumentLinks>({
    queryKey: ["/api/document-links"],
  });

  const activeTree = typeof activeCycle === "number" ? pasTree : tree;
  const isFocus = typeof activeCycle === "number" && activeCycle === focusYear;

  const filteredTree = useMemo(() => {
    if (!activeTree) return [];
    if (!searchQuery.trim()) return activeTree;
    const q = searchQuery.toLowerCase().trim();
    return activeTree
      .map((d) => ({
        ...d,
        objectives: d.objectives.filter(
          (o) =>
            o.name.toLowerCase().includes(q) ||
            o.code.toLowerCase().includes(q) ||
            d.name.toLowerCase().includes(q)
        ),
      }))
      .filter((d) => d.objectives.length > 0);
  }, [activeTree, searchQuery]);

  const handleObjectiveClick = (obj: ObjectiveWithPerm) => {
    if (!user) {
      setPendingObjectiveId(obj.id);
      setLoginOpen(true);
      return;
    }
    navigate(typeof activeCycle === "number" ? pasObjectivePath(activeCycle, obj.id, showRag) : `/objective/${obj.id}`);
  };

  const handleLoginSuccess = (open: boolean) => {
    setLoginOpen(open);
    if (!open && pendingObjectiveId) {
      navigate(typeof activeCycle === "number" ? pasObjectivePath(activeCycle, pendingObjectiveId, showRag) : `/objective/${pendingObjectiveId}`);
      setPendingObjectiveId(null);
    }
  };

  if (activeCycle === null || (activeCycle === "rdqa" && isLoading) || (typeof activeCycle === "number" && pasLoading)) {
    return (
      <div className="mx-auto max-w-6xl px-3 sm:px-4 py-6 sm:py-8 space-y-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="space-y-3">
            <Skeleton className="h-8 w-64" />
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((j) => (
                <Skeleton key={j} className="h-20 rounded-md" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const objectivesContent = (
    <div className="space-y-6 sm:space-y-8">
      <Tabs
        value={planningCycle}
        onValueChange={(value) => {
          if (value === "2021-2025") return setActiveCycle("rdqa");
          const yearsInCycle = (pasYears ?? []).filter((item) => item.planCycle === value);
          const pick = yearsInCycle.find((item) => item.year === focusYear) ?? yearsInCycle[0];
          if (pick) setActiveCycle(pick.year);
        }}
      >
        <TabsList
          className="grid w-full max-w-2xl h-auto p-1"
          style={{ gridTemplateColumns: `repeat(${planCycles.length + (seesHistory ? 1 : 0)}, minmax(0, 1fr))` }}
        >
          {seesHistory && <TabsTrigger value="2021-2025" className="min-h-12 text-left whitespace-normal" data-testid="tab-cycle-2021-2025">
            <span>
              <span className="block font-medium">Ciclo 2021–2025</span>
              <span className="block text-[10px] text-muted-foreground">Histórico de planejamento</span>
            </span>
          </TabsTrigger>}
          {planCycles.map((cycle) => {
            const hasFocus = (pasYears ?? []).some((item) => item.planCycle === cycle && item.year === focusYear);
            return (
              <TabsTrigger key={cycle} value={cycle} className="min-h-12 text-left whitespace-normal" data-testid={`tab-cycle-${cycle}`}>
                <span>
                  <span className="block font-medium">{cycleLabel(cycle)}</span>
                  <span className="block text-[10px] text-muted-foreground">{hasFocus ? "Foco atual da SEMUS" : "Plano de Saúde"}</span>
                </span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        {planningCycle === "2021-2025" ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border bg-muted/30 p-2">
            <span className="px-2 text-xs font-medium text-muted-foreground">Subpasta</span>
            <Button size="sm" variant="secondary" onClick={() => setActiveCycle("rdqa")} data-testid="tab-rdqa-rag">
              RDQAs e RAG
            </Button>
          </div>
        ) : (
          <Tabs value={String(activeCycle)} onValueChange={(value) => setActiveCycle(Number(value))} className="mt-3">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 p-2">
              <span className="px-2 text-xs font-semibold text-primary">Programações anuais</span>
              <TabsList className="h-auto flex-wrap">
                {cycleYears.map((item) => (
                  <TabsTrigger
                    key={item.year}
                    value={String(item.year)}
                    className={`gap-1 ${item.year === focusYear ? "font-semibold" : ""}`}
                    data-testid={`tab-pas-${item.year}`}
                  >
                    <span className="flex flex-col items-start leading-tight">
                      <span className="flex items-center gap-1">
                        PAS {item.year}
                        {item.year === focusYear && <Badge className="h-4 px-1 text-[9px]">Foco atual</Badge>}
                      </span>
                      <span className="text-[10px] font-normal text-muted-foreground">(RDQA 1, 2, 3 E RAG)</span>
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <div className="mt-2 grid max-w-xl grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Relatório">
              {[false, true].map((rag) => (
                <Button
                  key={String(rag)}
                  role="tab"
                  aria-selected={rag === showRag}
                  variant={rag === showRag ? "default" : "ghost"}
                  className="h-auto min-h-11 flex-col gap-0 whitespace-normal py-1.5"
                  onClick={() => setShowRag(rag)}
                  data-testid={rag ? "tab-home-rag" : "tab-home-rdqa"}
                >
                  <span>{rag ? `RAG ${activeCycle}` : "RDQA 1, 2 e 3"}</span>
                  <span className="text-xs font-normal opacity-80">{rag ? "Consolidado do ano" : "Quadrimestres"}</span>
                </Button>
              ))}
            </div>
          </Tabs>
        )}
      </Tabs>
      {typeof activeCycle === "number" && (
        <Card className="p-3 sm:p-4 border-primary/20 bg-primary/5">
          <p className="text-sm font-semibold">
            {isFocus
              ? `PAS ${activeCycle} — foco atual do ${cycleLabel(planningCycle).toLowerCase()}`
              : `PAS ${activeCycle} — Plano de Saúde ${planningCycle.replace("-", "–")}`}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {showRag
              ? `Relatório Anual de Gestão ${activeCycle}: o resultado do ano em cada meta, consolidado dos três RDQAs. Escolha um objetivo para preencher.`
              : `Esta programação anual detalha as metas de ${activeCycle}. Cada chefia registra os resultados por meta em Q1, Q2 e Q3.`}
          </p>
          <Button size="sm" className="mt-3" onClick={() => navigate(`/painel?ano=${activeCycle}${showRag ? "&periodo=RAG" : ""}`)} data-testid="button-open-dashboard">
            <BarChart3 className="h-4 w-4 mr-1" /> Abrir painel de metas (BI)
          </Button>
          {seesHistory && (
            <Button size="sm" variant="outline" className="mt-3 sm:ml-2" onClick={() => navigate(`/apresentacao?ano=${activeCycle}${showRag ? "&periodo=RAG" : ""}`)} data-testid="button-open-presentation">
              <Presentation className="h-4 w-4 mr-1" /> Gerar apresentação do Conselho
            </Button>
          )}
          {user && (
            <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="pas-exports-home">
              <span className="text-xs text-muted-foreground">
                {user.role === "EDITOR" ? "Baixar o que preenchi:" : "Baixar todos os objetivos:"}
              </span>
              <Button size="sm" variant="outline" asChild>
                <a href={`/api/pas-${activeCycle}/export/xlsx`} data-testid="link-export-pas-xlsx"><FileDown className="h-4 w-4 mr-1" /> Excel</a>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={`/api/pas-${activeCycle}/export/pdf`} data-testid="link-export-pas-pdf"><FileDown className="h-4 w-4 mr-1" /> PDF</a>
              </Button>
              <span className="w-full text-xs text-muted-foreground">
                Com as fotos, os links e a lista dos demais arquivos. Com muitas fotos, o arquivo pode levar alguns minutos para ficar pronto.
              </span>
            </div>
          )}
        </Card>
      )}
      {activeCycle === "rdqa" && <Introducao />}
      <div className="relative">
        <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Pesquisar objetivo..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 h-11"
          data-testid="input-search"
        />
      </div>

      {filteredTree.length === 0 && searchQuery && (
        <div className="text-center py-8">
          <p className="text-muted-foreground text-sm">
            Nenhum objetivo encontrado para "{searchQuery}".
          </p>
        </div>
      )}

      {filteredTree.map((directive) => {
        const Icon = directiveIcons[directive.slug] || Target;
        const colorClasses = directiveColors[directive.slug] || "";
        const iconBg = directiveIconBg[directive.slug] || "bg-primary";

        return (
          <section
            key={directive.id}
            data-testid={`section-directive-${directive.id}`}
          >
            <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-4">
              <div
                className={`flex items-center justify-center h-7 w-7 sm:h-8 sm:w-8 rounded-md ${iconBg} text-white shrink-0`}
              >
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
              <h3 className="text-base sm:text-lg font-semibold leading-tight min-w-0 truncate">
                {directive.name}
              </h3>
              <Badge variant="secondary" className="ml-auto shrink-0 text-xs">
                {directive.objectives.length}{" "}
                {directive.objectives.length === 1 ? "obj." : "obj."}
              </Badge>
            </div>

            <div className="grid gap-2 sm:gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {directive.objectives.map((obj) => {
                const ObjectiveIcon = objectiveIcons[obj.id % objectiveIcons.length];

                return (
                <Card
                  key={obj.id}
                  className="group cursor-pointer border-border/80 p-3 sm:p-4 transition-all hover:border-primary/40 hover:shadow-md active:bg-muted/50"
                  onClick={() => handleObjectiveClick(obj)}
                  data-testid={`card-objective-${obj.id}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${colorClasses}`}>
                      <ObjectiveIcon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge
                          variant="outline"
                          className={`text-xs ${colorClasses}`}
                        >
                          {obj.code}
                        </Badge>
                        {user && obj.canEdit && (
                          <PenLine className="h-3 w-3 text-primary shrink-0" />
                        )}
                        {user && !obj.canEdit && (
                          <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
                        )}
                        {!user && (
                          <Eye className="h-3 w-3 text-muted-foreground shrink-0" />
                        )}
                      </div>
                      <p className="text-sm font-medium leading-snug">
                        {obj.name}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Card>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="mx-auto max-w-6xl px-3 sm:px-4 py-4 sm:py-8">
        <Card className="mb-5 overflow-hidden border-primary/15 bg-gradient-to-r from-primary/5 via-background to-[#004552]/5">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ClipboardList className="h-6 w-6" />
              </div>
              <div>
                <p className="text-lg font-bold leading-tight">SEMUS</p>
                <p className="text-xs text-muted-foreground">Secretaria Municipal de Saúde de Varginha</p>
              </div>
            </div>
            <div className="flex items-center gap-3 sm:gap-5">
              <img src={prefeituraLogoPath} alt="Prefeitura Municipal de Varginha" className="h-16 w-28 rounded object-cover object-center mix-blend-multiply" />
              <div className="rounded-md bg-[#075c73] px-2 py-1.5">
                <img src={cuidaMaisLogoPath} alt="Cuida Mais Varginha" className="h-8 w-auto object-contain" />
              </div>
              <img src={semusOfficialLogoPath} alt="SEMUS Varginha — Secretaria Municipal de Saúde" className="h-12 w-36 object-contain" />
            </div>
          </div>
        </Card>
        <Card className="mb-5 border-primary/20 bg-primary/5 p-4 sm:p-5" data-testid="card-official-documents">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-semibold">Documentos oficiais</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Consulte o Plano Municipal de Saúde e a Programação Anual de Saúde vigentes.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {documentLinks?.pmsUrl && (
                <Button size="sm" variant="outline" asChild data-testid="link-pms">
                  <a href={documentLinks.pmsUrl} target="_blank" rel="noreferrer">
                    Plano Municipal de Saúde <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </a>
                </Button>
              )}
              {(pasYears ?? []).filter((item) => item.documentUrl).map((item) => (
                <Button key={item.year} size="sm" variant={item.year === focusYear ? "default" : "outline"} asChild data-testid={`link-pas-${item.year}`}>
                  <a href={item.documentUrl} target="_blank" rel="noreferrer">
                    PAS {item.year} <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </a>
                </Button>
              ))}
              {!documentLinks?.pmsUrl && !(pasYears ?? []).some((item) => item.documentUrl) && (
                <span className="self-center text-sm text-muted-foreground">Links em atualização.</span>
              )}
            </div>
          </div>
        </Card>
        <div className="mb-5 sm:mb-8">
          <div className="flex items-center gap-2 sm:gap-3 mb-1 sm:mb-2">
            <ClipboardList className="h-5 w-5 sm:h-7 sm:w-7 text-primary shrink-0" />
            <h2
              className="text-lg sm:text-2xl font-bold"
              data-testid="text-page-title"
            >
              {activeCycle === "rdqa" ? "Ciclo 2021–2025" : cycleLabel(planningCycle)}
            </h2>
            <Badge variant="secondary" className="shrink-0">
              {activeCycle === "rdqa" ? "RDQAs e RAG" : isFocus ? `PAS ${activeCycle} · Foco atual` : `PAS ${activeCycle}`}
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs sm:text-sm max-w-2xl">
            {activeCycle !== "rdqa"
              ? `Acesse uma diretriz para acompanhar a meta anual de ${activeCycle} e registrar resultados por quadrimestre (RDQA 1, 2 e 3) e no ano (RAG).`
              : "Consulte o histórico do ciclo anterior por meio dos relatórios RDQAs e RAG."}
            {!user && " Faça login para editar os resultados."}
          </p>
        </div>

        {seesHistory ? (
          <>
            <div className="sm:hidden mb-4">
              <Select value={activeTab} onValueChange={setActiveTab}>
                <SelectTrigger className="w-full h-11" data-testid="select-tab-mobile">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="objetivos">
                    Objetivos
                  </SelectItem>
                  {exportsAll && <SelectItem value="exportacoes">Exportações</SelectItem>}
                  <SelectItem value="arquivadas">
                    Histórico arquivado
                  </SelectItem>
                  {isAdmin && <SelectItem value="usuarios">Usuários</SelectItem>}
                  {isAdmin && <SelectItem value="documentos">Documentos</SelectItem>}
                </SelectContent>
              </Select>
            </div>

            <div className="hidden sm:block">
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="mb-6" data-testid="tabs-home">
                  <TabsTrigger value="objetivos" data-testid="tab-objetivos">
                    <ClipboardList className="h-4 w-4 mr-1" /> Objetivos
                  </TabsTrigger>
                  {exportsAll && <TabsTrigger value="exportacoes" data-testid="tab-exportacoes">
                    <FileDown className="h-4 w-4 mr-1" /> Exportações
                  </TabsTrigger>}
                  <TabsTrigger value="arquivadas" data-testid="tab-arquivadas">
                    <Archive className="h-4 w-4 mr-1" /> Histórico arquivado
                  </TabsTrigger>
                  {isAdmin && <TabsTrigger value="usuarios" data-testid="tab-usuarios">
                    <Users className="h-4 w-4 mr-1" /> Usuários
                  </TabsTrigger>}
                  {isAdmin && <TabsTrigger value="documentos" data-testid="tab-documentos">
                    <FileText className="h-4 w-4 mr-1" /> Documentos
                  </TabsTrigger>}
                </TabsList>
              </Tabs>
            </div>

            {activeTab === "objetivos" && objectivesContent}
            {exportsAll && activeTab === "exportacoes" && (
              <AdminExportPanel
                year={typeof activeCycle === "number" ? activeCycle : 2025}
              />
            )}
            {activeTab === "arquivadas" && <AdminArchivedGoalsPanel />}
            {isAdmin && activeTab === "usuarios" && <AdminUsersPanel />}
            {isAdmin && activeTab === "documentos" && <AdminDocumentLinksPanel />}
          </>
        ) : (
          objectivesContent
        )}
      </div>
      <LoginModal open={loginOpen} onOpenChange={handleLoginSuccess} />
    </>
  );
}
