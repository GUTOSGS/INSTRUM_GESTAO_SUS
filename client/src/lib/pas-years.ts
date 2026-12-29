import { useQuery } from "@tanstack/react-query";

export type PasYearInfo = {
  year: number;
  planCycle: string;
  isCurrent: boolean;
  documentUrl: string;
};

/** Ano da PAS na URL ("/pas-2028/objective/5" -> 2028); null fora da PAS. */
export function pasYearFromPath(pathname: string): number | null {
  const match = /^\/pas-(\d{4})(\/|$)/.exec(pathname);
  return match ? Number(match[1]) : null;
}

/** Página do objetivo. A aba do RAG fica no endereço ("?aba=rag"), para o link e o Voltar funcionarem. */
export function pasObjectivePath(year: number, objectiveId: number, rag = false) {
  return `/pas-${year}/objective/${objectiveId}${rag ? RAG_TAB : ""}`;
}

export const RAG_TAB = "?aba=rag";
export const isRagTab = (search: string) => new URLSearchParams(search).get("aba") === "rag";

/** Anos da PAS cadastrados, do mais antigo para o mais novo. */
export function usePasYears() {
  return useQuery<PasYearInfo[]>({ queryKey: ["/api/pas-years"], staleTime: 60_000 });
}

export function currentPasYear(years: PasYearInfo[] | undefined): number | null {
  if (!years || years.length === 0) return null;
  return (years.find((item) => item.isCurrent) ?? years[years.length - 1]).year;
}
