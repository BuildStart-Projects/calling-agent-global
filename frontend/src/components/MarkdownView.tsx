import { Fragment, type ReactNode } from "react";
import { marked, type Token, type Tokens } from "marked";
import { cn } from "@/lib/utils";

const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Shows Markdown as plain React elements: HTML inside the text is displayed as text, never run. */
export function MarkdownView({ text, className }: { text: string; className?: string }) {
  return <div className={cn("space-y-3 break-words text-sm leading-relaxed", className)}>{blocks(marked.lexer(text))}</div>;
}

function blocks(tokens: Token[]): ReactNode[] {
  return tokens.map((t, i) => <Fragment key={i}>{block(t)}</Fragment>);
}

function block(t: Token): ReactNode {
  switch (t.type) {
    case "space": case "def": return null;
    case "heading": return <p className={cn("font-semibold", t.depth === 1 ? "text-base" : t.depth === 2 ? "pt-1 text-[15px]" : "")}>{inline(t.tokens, t.text)}</p>;
    case "paragraph": return <p className="whitespace-pre-line">{inline(t.tokens, t.text)}</p>;
    case "text": return <span className="whitespace-pre-line">{inline(t.tokens, t.text)}</span>;
    case "hr": return <hr />;
    case "blockquote": return <blockquote className="space-y-2 border-l-2 pl-3 text-muted-foreground">{blocks(t.tokens ?? [])}</blockquote>;
    case "code": return <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{t.text}</pre>;
    case "list": {
      const list = t as Tokens.List;
      const items = list.items.map((it, i) => (
        <li key={i}>{it.task && <span aria-hidden>{it.checked ? "☑ " : "☐ "}</span>}{blocks(it.tokens)}</li>
      ));
      return list.ordered
        ? <ol start={Number(list.start) || 1} className="list-decimal space-y-1 pl-5">{items}</ol>
        : <ul className="list-disc space-y-1 pl-5">{items}</ul>;
    }
    case "table": {
      const table = t as Tokens.Table;
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead><tr>{table.header.map((c, i) => <th key={i} className="border px-2 py-1 text-left font-medium">{inline(c.tokens, c.text)}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border px-2 py-1 align-top">{inline(c.tokens, c.text)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    default: return <p className="whitespace-pre-wrap">{t.raw}</p>; // anything else: show the original text
  }
}

function inline(tokens: Token[] | undefined, fallback: string): ReactNode {
  if (!tokens?.length) return unescape(fallback);
  return tokens.map((t, i) => <Fragment key={i}>{span(t)}</Fragment>);
}

function span(t: Token): ReactNode {
  switch (t.type) {
    case "strong": return <strong>{inline(t.tokens, t.text)}</strong>;
    case "em": return <em>{inline(t.tokens, t.text)}</em>;
    case "del": return <del>{inline(t.tokens, t.text)}</del>;
    case "codespan": return <code className="rounded bg-muted px-1 text-xs">{unescape(t.text)}</code>;
    case "br": return <br />;
    case "link": return /^(https?:|mailto:|tel:)/i.test(t.href)
      ? <a href={t.href} target="_blank" rel="noopener noreferrer" className="underline">{inline(t.tokens, t.text)}</a>
      : t.raw;
    case "escape": return unescape(t.text);
    case "text": return t.tokens?.length ? inline(t.tokens, t.text) : unescape(t.text);
    default: return t.raw;
  }
}
