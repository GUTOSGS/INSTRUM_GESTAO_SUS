import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { LoginModal } from "@/components/login-modal";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  ShieldCheck,
} from "lucide-react";
import AdminExportPanel from "./admin-exports";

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

const directiveIcons: Record<string, typeof Stethoscope> = {
  "atencao-basica": Stethoscope,
  "media-alta-complexidade": Building2,
  "assistencia-farmaceutica": Pill,
  "vigilancia-saude": Search,
  "administracao-geral": Settings2,
};

const directiveColors: Record<string, string> = {
  "atencao-basica": "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  "media-alta-complexidade": "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  "assistencia-farmaceutica": "bg-purple-500/10 text-purple-700 dark:text-purple-400",
  "vigilancia-saude": "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  "administracao-geral": "bg-rose-500/10 text-rose-700 dark:text-rose-400",
};

const directiveIconBg: Record<string, string> = {
  "atencao-basica": "bg-emerald-500",
  "media-alta-complexidade": "bg-blue-500",
  "assistencia-farmaceutica": "bg-purple-500",
  "vigilancia-saude": "bg-amber-500",
  "administracao-geral": "bg-rose-500",
};

export default function Home() {
  const { user, isAdmin } = useAuth();
  const [, navigate] = useLocation();
  const [loginOpen, setLoginOpen] = useState(false);
  const [pendingObjectiveId, setPendingObjectiveId] = useState<number | null>(null);

  const { data: tree, isLoading } = useQuery<DirectiveWithObjectives[]>({
    queryKey: ["/api/directives"],
  });

  const handleObjectiveClick = (obj: ObjectiveWithPerm) => {
    if (!user) {
      setPendingObjectiveId(obj.id);
      setLoginOpen(true);
      return;
    }
    navigate(`/objective/${obj.id}`);
  };

  const handleLoginSuccess = (open: boolean) => {
    setLoginOpen(open);
    if (!open && pendingObjectiveId) {
      navigate(`/objective/${pendingObjectiveId}`);
      setPendingObjectiveId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="space-y-3">
            <Skeleton className="h-8 w-64" />
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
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
    <div className="space-y-8">
      {tree?.map((directive) => {
        const Icon = directiveIcons[directive.slug] || Target;
        const colorClasses = directiveColors[directive.slug] || "";
        const iconBg = directiveIconBg[directive.slug] || "bg-primary";

        return (
          <section key={directive.id} data-testid={`section-directive-${directive.id}`}>
            <div className="flex items-center gap-3 mb-4">
              <div
                className={`flex items-center justify-center h-8 w-8 rounded-md ${iconBg} text-white`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <h3 className="text-lg font-semibold">{directive.name}</h3>
              <Badge variant="secondary" className="ml-auto">
                {directive.objectives.length}{" "}
                {directive.objectives.length === 1 ? "objetivo" : "objetivos"}
              </Badge>
            </div>

            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {directive.objectives.map((obj) => (
                <Card
                  key={obj.id}
                  className="group cursor-pointer hover-elevate p-4 transition-colors"
                  onClick={() => handleObjectiveClick(obj)}
                  data-testid={`card-objective-${obj.id}`}
                >
                  <div className="flex items-start justify-between gap-2">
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
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <ClipboardList className="h-7 w-7 text-primary" />
            <h2 className="text-2xl font-bold" data-testid="text-page-title">
              Relatórios de Gestão
            </h2>
            <Badge variant="secondary">2025</Badge>
          </div>
          <p className="text-muted-foreground text-sm max-w-2xl">
            Selecione um objetivo para visualizar ou preencher os resultados
            por período (Q1, Q2, Q3, RAG).
            {!user && " Faça login para editar os resultados."}
          </p>
        </div>

        {isAdmin ? (
          <Tabs defaultValue="objetivos">
            <TabsList className="mb-6" data-testid="tabs-home">
              <TabsTrigger value="objetivos" data-testid="tab-objetivos">
                <ClipboardList className="h-4 w-4 mr-1" /> Objetivos
              </TabsTrigger>
              <TabsTrigger value="exportacoes" data-testid="tab-exportacoes">
                <FileDown className="h-4 w-4 mr-1" /> Exportações
              </TabsTrigger>
            </TabsList>
            <TabsContent value="objetivos">
              {objectivesContent}
            </TabsContent>
            <TabsContent value="exportacoes">
              <AdminExportPanel />
            </TabsContent>
          </Tabs>
        ) : (
          objectivesContent
        )}
      </div>
      <LoginModal open={loginOpen} onOpenChange={handleLoginSuccess} />
    </>
  );
}
