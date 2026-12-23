import type { Schemas } from "./api";

/** Même code que web/lib/rich-text.ts. Texte d'une rubrique, limité par le serveur à ces éléments. */
export type Block = { type: "paragraph" | "heading" | "bulletList" | "orderedList" | "listItem" | "text" | "hardBreak"; text?: string; marks?: { type: string }[]; content?: Block[] };
type Content = Schemas["ReportSection"]["content"];

export const blocks = (content: Content) => content.content as unknown as Block[];

// Le contrat ne décrit pas les nœuds un par un, d'où les conversions de type
/** Une ligne saisie devient un paragraphe. */
export const toContent = (text: string): Content => ({
  type: "doc",
  content: text.trim() === "" ? [] : text.trimEnd().split("\n").map((line) => ({ type: "paragraph", content: line === "" ? [] : [{ type: "text", text: line }] })) as unknown as Content["content"],
});

const inline = (block: Block): string => (block.type === "hardBreak" ? "\n" : (block.text ?? (block.content ?? []).map(inline).join("")));

export function toText(content: Content): string {
  const lines = (list: Block[], prefix = ""): string[] => list.flatMap((block, index) => {
    if (block.type === "bulletList" || block.type === "orderedList") {
      return (block.content ?? []).flatMap((item, position) => lines(item.content ?? [], block.type === "bulletList" ? "- " : `${position + 1}. `));
    }
    return [`${index === 0 ? prefix : ""}${inline(block)}`];
  });
  return lines(blocks(content)).join("\n");
}
