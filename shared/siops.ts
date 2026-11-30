/**
 * Situação financeira da saúde a partir do SIOPS (Anexo 12 do RREO:
 * "Demonstrativo das Receitas e Despesas com Ações e Serviços Públicos de Saúde").
 *
 * Tipos e regras usados pelo servidor (coleta) e pela tela /financeiro.
 */

/** Município padrão: Varginha-MG. Pode ser trocado por SIOPS_IBGE / SIOPS_MUNICIPIO no Render. */
export const DEFAULT_SIOPS_IBGE = "317070";
export const DEFAULT_SIOPS_MUNICIPIO = "Varginha";

/** Mínimo de aplicação em ASPS para municípios (LC 141/2012, art. 7º). */
export const ASPS_MINIMUM_PERCENT = 15;

export const BIMESTERS = [1, 2, 3, 4, 5, 6] as const;
export type Bimester = typeof BIMESTERS[number];

/** Bimestre que fecha cada relatório quadrimestral: RDQA 1 = até abril, RDQA 2 = até agosto, RDQA 3/RAG = ano. */
export const REPORT_BIMESTER = { Q1: 2, Q2: 4, Q3: 6, RAG: 6 } as const;
export const BIMESTER_LABELS: Record<Bimester, string> = {
  1: "1º bim (jan–fev)",
  2: "2º bim (até abr) · RDQA 1",
  3: "3º bim (até jun)",
  4: "4º bim (até ago) · RDQA 2",
  5: "5º bim (até out)",
  6: "6º bim (ano) · RDQA 3 / RAG",
};

/** Três fases da despesa (valores acumulados até o bimestre). */
export interface PhaseValues {
  empenhada: number | null;
  liquidada: number | null;
  paga: number | null;
}

export interface RevenueLine {
  rotulo: string;
  previsaoInicial: number | null;
  previsaoAtualizada: number | null;
  realizada: number | null;
  percentual: number | null;
}

export interface ExpenseValues extends PhaseValues {
  dotacaoInicial: number | null;
  dotacaoAtualizada: number | null;
  /** Inscritas em restos a pagar não processados. */
  restosAPagar: number | null;
}

export type SubfunctionKey =
  | "atencao_basica"
  | "assistencia_hospitalar"
  | "suporte_profilatico"
  | "vigilancia_sanitaria"
  | "vigilancia_epidemiologica"
  | "alimentacao_nutricao"
  | "outras_subfuncoes"
  | "total"
  | "outro";

export const SUBFUNCTION_LABELS: Record<Exclude<SubfunctionKey, "total" | "outro">, string> = {
  atencao_basica: "Atenção Básica",
  assistencia_hospitalar: "Assistência Hospitalar e Ambulatorial",
  suporte_profilatico: "Suporte Profilático e Terapêutico",
  vigilancia_sanitaria: "Vigilância Sanitária",
  vigilancia_epidemiologica: "Vigilância Epidemiológica",
  alimentacao_nutricao: "Alimentação e Nutrição",
  outras_subfuncoes: "Outras Subfunções",
};

export interface ExpenseLine extends ExpenseValues {
  rotulo: string;
  chave: SubfunctionKey;
  /** Despesas correntes e de capital da subfunção (quando o quadro detalha). */
  correntes: ExpenseValues | null;
  capital: ExpenseValues | null;
}

export interface SiopsReport {
  uf: string;
  municipio: string;
  ano: number;
  bimestre: Bimester;
  rotuloPeriodo: string;
  homologadoEm: string | null;
  /** Receitas de impostos e transferências constitucionais (base de cálculo do mínimo). */
  receitasBase: { linhas: RevenueLine[]; total: RevenueLine | null };
  /** Despesas com ASPS (recursos próprios), por subfunção. */
  despesasAsps: { linhas: ExpenseLine[]; total: ExpenseLine | null };
  apuracao: {
    totalAsps: PhaseValues;
    valorAplicado: PhaseValues;
    minimo: number | null;
    diferenca: PhaseValues;
    limiteNaoCumprido: PhaseValues;
    percentual: PhaseValues;
  };
  /** Receitas adicionais (transferências SUS da União, do Estado etc.). */
  receitasAdicionais: { linhas: RevenueLine[]; total: RevenueLine | null };
  /** Despesas com saúde não computadas no mínimo (pagas com transferências). */
  despesasNaoComputadas: { linhas: ExpenseLine[]; total: ExpenseLine | null };
  /** Despesas totais com saúde (próprios + transferidos), por subfunção. */
  despesasTotais: { linhas: ExpenseLine[]; total: ExpenseLine | null; recursosProprios: ExpenseLine | null };
}

/**
 * Percentual que vale para a LC 141 no período: nos cinco primeiros bimestres o
 * SIOPS acompanha pela despesa liquidada; no 6º, pela empenhada (nota 1 do Anexo 12).
 */
export function officialAspsPercent(report: Pick<SiopsReport, "bimestre" | "apuracao">): number | null {
  return report.bimestre === 6 ? report.apuracao.percentual.empenhada : report.apuracao.percentual.liquidada;
}

export function officialPhase(bimestre: number): keyof PhaseValues {
  return bimestre === 6 ? "empenhada" : "liquidada";
}

/** Correntes x capital somando ASPS e não computadas (aproxima os blocos de Manutenção e de Estruturação). */
export function economicCategoryTotals(report: SiopsReport): { correntes: ExpenseValues; capital: ExpenseValues } {
  const empty = (): ExpenseValues => ({ dotacaoInicial: 0, dotacaoAtualizada: 0, empenhada: 0, liquidada: 0, paga: 0, restosAPagar: 0 });
  const result = { correntes: empty(), capital: empty() };
  const lines = [...report.despesasAsps.linhas, ...report.despesasNaoComputadas.linhas];
  for (const line of lines) {
    for (const kind of ["correntes", "capital"] as const) {
      const values = line[kind];
      if (!values) continue;
      for (const key of Object.keys(result[kind]) as Array<keyof ExpenseValues>) {
        result[kind][key] = (result[kind][key] ?? 0) + (values[key] ?? 0);
      }
    }
  }
  return result;
}
