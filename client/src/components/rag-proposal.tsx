import { Button } from "@/components/ui/button";
import type { RagProposal } from "@shared/rag";

/** Consolidado proposto a partir dos três RDQAs, abaixo do campo do RAG. */
export function RagProposalHint({ proposal, current, disabled, templateId, onUse }: {
  proposal: RagProposal;
  current: string;
  disabled: boolean;
  templateId: number;
  onUse: (value: string) => void;
}) {
  if (disabled) return null;
  return (
    <div className="mt-1.5 space-y-1 text-left" data-testid={`rag-proposal-${templateId}`}>
      {proposal.options.map((option) => (
        <Button
          key={option.label}
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-9 w-full justify-start whitespace-normal px-2 py-1 text-left text-xs"
          disabled={current.trim() === option.value}
          onClick={() => onUse(option.value)}
        >
          <span><b>Usar {option.value}</b><span className="block font-normal text-muted-foreground">{option.label}</span></span>
        </Button>
      ))}
      {proposal.note && <p className="text-xs text-muted-foreground">{proposal.note}</p>}
    </div>
  );
}
