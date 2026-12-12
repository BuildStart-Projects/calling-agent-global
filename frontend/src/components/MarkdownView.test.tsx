import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownView } from "./MarkdownView";

const html = (text: string) => renderToStaticMarkup(<MarkdownView text={text} />);

describe("MarkdownView", () => {
  it("shows headings, lists, tables and Sinhala text", () => {
    const out = html("# Step 1\n\nකියන්න, **මම** කොහොමද?\n\n1. one\n2. two\n   - inner\n\n| a | b |\n|---|---|\n| 1 | Rs 4,900 |\n");
    for (const s of ["Step 1", "<strong>මම</strong>", "<ol", "<ul", "inner", "Rs 4,900", "<table"]) expect(out).toContain(s);
  });
  it("shows HTML as text and drops unsafe links", () => {
    const out = html("<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [ok](https://a.b)");
    expect(out).not.toMatch(/<script|<img|href="javascript/);
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain('href="https://a.b"');
  });
});
