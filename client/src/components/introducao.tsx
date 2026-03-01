import { useState } from "react";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, BookOpen } from "lucide-react";
import { introducaoContent } from "@/content/introducao";

function BrandingImage({ src, alt }: { src: string; alt: string }) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        className="flex items-center justify-center bg-muted/50 border border-dashed rounded-md px-4 py-6 text-center"
        style={{ minHeight: 80 }}
        data-testid={`placeholder-${alt.toLowerCase().replace(/\s+/g, "-")}`}
      >
        <p className="text-xs text-muted-foreground">
          Envie a imagem:<br />
          <code className="text-[10px]">{src}</code>
        </p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setHasError(true)}
      className="max-h-16 sm:max-h-20 md:max-h-24 w-auto object-contain"
      data-testid={`img-${alt.toLowerCase().replace(/\s+/g, "-")}`}
    />
  );
}

function renderMarkdown(md: string) {
  const lines = md.trim().split("\n");
  const elements: JSX.Element[] = [];
  let i = 0;
  let key = 0;
  let inTable = false;
  let tableRows: string[][] = [];
  let tableHeaders: string[] = [];

  const flushTable = () => {
    if (tableHeaders.length > 0) {
      elements.push(
        <div key={key++} className="overflow-x-auto my-3">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b bg-muted/50">
                {tableHeaders.map((h, hi) => (
                  <th key={hi} className="text-left px-3 py-2 font-semibold text-xs">
                    {renderInline(h.trim())}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, ri) => (
                <tr key={ri} className="border-b">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-xs">
                      {renderInline(cell.trim())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    inTable = false;
    tableRows = [];
    tableHeaders = [];
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("|") && line.includes("|")) {
      const cells = line.split("|").filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);
      if (!inTable) {
        inTable = true;
        tableHeaders = cells;
        if (i + 1 < lines.length && lines[i + 1].match(/^\|[\s-|]+\|$/)) {
          i += 2;
          continue;
        }
      } else {
        tableRows.push(cells);
      }
      i++;
      continue;
    }

    if (inTable) {
      flushTable();
    }

    if (line.startsWith("### ")) {
      elements.push(
        <h4 key={key++} className="text-sm font-semibold mt-4 mb-2">
          {renderInline(line.slice(4))}
        </h4>
      );
    } else if (line.startsWith("## ")) {
      elements.push(
        <h3 key={key++} className="text-base font-bold mt-5 mb-2">
          {renderInline(line.slice(3))}
        </h3>
      );
    } else if (line.startsWith("- ")) {
      const listItems: string[] = [line.slice(2)];
      while (i + 1 < lines.length && lines[i + 1].startsWith("- ")) {
        i++;
        listItems.push(lines[i].slice(2));
      }
      elements.push(
        <ul key={key++} className="list-disc list-inside space-y-1 my-2 text-sm text-muted-foreground">
          {listItems.map((item, li) => (
            <li key={li}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    } else if (line === "---") {
      elements.push(<hr key={key++} className="my-4 border-border" />);
    } else if (line.trim() === "") {
      // skip
    } else {
      elements.push(
        <p key={key++} className="text-sm text-muted-foreground leading-relaxed my-2">
          {renderInline(line)}
        </p>
      );
    }

    i++;
  }

  if (inTable) flushTable();

  return elements;
}

function renderInline(text: string): (string | JSX.Element)[] {
  const parts: (string | JSX.Element)[] = [];
  const regex = /\*\*(.+?)\*\*|`(.+?)`/g;
  let lastIndex = 0;
  let match;
  let k = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[1]) {
      parts.push(<strong key={k++} className="font-semibold text-foreground">{match[1]}</strong>);
    } else if (match[2]) {
      parts.push(<code key={k++} className="bg-muted px-1 py-0.5 rounded text-xs font-mono">{match[2]}</code>);
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

export function Introducao() {
  const [isOpen, setIsOpen] = useState(() => window.innerWidth >= 768);

  return (
    <Card className="mb-6 sm:mb-8 overflow-hidden" data-testid="card-introducao">
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <button
            className="flex w-full items-center justify-between px-4 py-3 sm:px-6 sm:py-4 hover:bg-muted/50 transition-colors cursor-pointer"
            data-testid="button-toggle-introducao"
            aria-expanded={isOpen}
          >
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />
              <span className="text-sm sm:text-base font-semibold">Introdução</span>
            </div>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${
                isOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="px-4 pb-4 sm:px-6 sm:pb-6">
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-8 py-4 sm:py-6 border-b mb-4">
              <BrandingImage
                src="/branding/sus.png"
                alt="Sistema Único de Saúde (SUS)"
              />
              <BrandingImage
                src="/branding/semus-varginha.png"
                alt="SEMUS Varginha"
              />
            </div>

            <div className="prose-sm max-w-none">
              {renderMarkdown(introducaoContent)}
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
