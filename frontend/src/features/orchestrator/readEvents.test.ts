import { describe, expect, it } from "vitest";
import { readEvents } from "./useOrchestrator";

const stream = (parts: string[]) => new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });

describe("readEvents", () => {
  it("puts events together that arrive in pieces, also in the middle of a letter", async () => {
    const got: unknown[] = [], bytes = new TextEncoder().encode('event: token\ndata: {"text":"ආයුබෝවන්"}\n\n');
    const cut = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes.slice(0, 31)); c.enqueue(bytes.slice(31)); c.close(); } });
    await readEvents(cut, (e, d) => got.push([e, d.text]));
    await readEvents(stream(["event: a\nda", 'ta: {"n":1}\n', '\nevent: b\ndata: {"n":2}\n\n']), (e, d) => got.push([e, d.n]));
    expect(got).toEqual([["token", "ආයුබෝවන්"], ["a", 1], ["b", 2]]);
  });
});
