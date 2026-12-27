// Reads a file the owner gave the setup chat. The browser sends the text of the file, or pictures of its pages when it has
// no text (a photo, a scan), a few pages in each request. See _shared/file-reading.ts for how it is read.
//   → { status: "ready" | "more" | "need_images" | "failed", headline?, message? }
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, log, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { chargeUsage } from "../_shared/credits.ts";
import { requireGate } from "../_shared/entitlements.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";
import type { Usage } from "../_shared/llm.ts";
import { DIRECT_LIMIT, digestText, hasFacts, headline, isDigest, mergeDigests, readImages, readText, type Digest } from "../_shared/file-reading.ts";

const Body = z.object({
  agent_id: z.string().uuid(),
  document_id: z.string().uuid(),
  text: z.string().max(200_000).optional(),
  /** Pages as pictures, already made smaller by the browser. */
  images: z.array(z.string().max(1_600_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)).min(1).max(3).optional(),
  part: z.number().int().min(1).max(8).default(1),
  parts: z.number().int().min(1).max(8).default(1),
  pages: z.number().int().min(0).max(500).optional(),
  /** Some pages of this PDF have no text: they follow as pictures (`keep`: added to what the text gave). */
  more_pages: z.boolean().optional(),
  keep: z.boolean().optional(),
}).refine((b) => b.text !== undefined || b.images, "Nothing to read.");

const RAW_CAP = 60_000;
const NOT_CLEAR = "I couldn't read this clearly. Try a sharper photo, or type the details here.";

serveHandler("documents-ingest", async (req, { requestId }) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "invalid", "Invalid request.");
  const body = parsed.data;
  const { agent, workspace, db, user } = await requireAgentAccess(req, body.agent_id);
  // Local packages: document upload stops while the cycle has lapsed (D17). Global: only pictures need credits, like the chat.
  if (workspace.market === "local") await requireGate(db, workspace.id, "orchestrator", 0, "");
  else if (body.images) await requireGate(db, workspace.id, "orchestrator", 0.05, "You're out of credits. Top up or upgrade to keep going.");
  await enforceRateLimit(db, `docs:${user.id}`, 40, 600, "Too many uploads at once. Please wait a few minutes.");

  const { data: doc } = await db.from("documents").select("*").eq("id", body.document_id).eq("agent_id", agent.id).maybeSingle();
  if (!doc) throw new HttpError(404, "not_found", "Document not found.");
  const set = async (v: Record<string, unknown>) => { const { error } = await db.from("documents").update(v).eq("id", doc.id); if (error) throw new HttpError(500, "save_failed", "Couldn't save what I read. Please try again."); };
  const fail = async (error: string, message: string) => { await set({ status: "failed", error }); return json(req, { status: "failed", message }); };
  const last = body.part >= body.parts && !body.more_pages, whole = body.parts === 1 && !body.more_pages && !body.keep;

  const text = body.text === undefined ? null : normalize(body.text).slice(0, RAW_CAP);
  if (text !== null && text.length < 8 && !body.more_pages) return await fail("unreadable", NOT_CLEAR);
  // The same file again: what was read before, for free.
  const hash = await fingerprint(body.images ? body.images.join("") : text!);
  const { data: same } = await db.from("documents").select("digest,raw_text").eq("agent_id", agent.id).eq("content_hash", hash).eq("status", "ready").neq("id", doc.id).limit(1).maybeSingle();

  let digest: Digest | null, partly = false, usage: Usage = { input_tokens: 0, output_tokens: 0, estimated: false };
  if (same && whole && (isDigest(same.digest) || same.digest === null)) digest = same.digest;
  else if (whole && !body.images && text!.length <= DIRECT_LIMIT) digest = null; // short: the setup chat reads it itself
  else {
    const before = (body.part > 1 || body.keep) && isDigest(doc.digest) ? doc.digest : null;
    if (!before) await set({ status: "extracting", ...(text !== null ? { raw_text: text } : {}), pages: body.pages ?? null, digest: null });
    let r: Awaited<ReturnType<typeof readText>> | null = null;
    try { r = body.images ? await readImages(db, body.images) : await readText(db, text!); } catch (e) {
      console.error(JSON.stringify({ fn: "documents-ingest", requestId, agent: agent.id, error: String(e) }));
      // What was read from the other pages is still good.
      if (before && hasFacts(before)) partly = true;
      else return await fail("ai_unavailable", "I can't read files right now. Please try again in a moment, or type the details here.");
    }
    if (r) usage = r.usage;
    if (r && usage.input_tokens) {
      await chargeUsage(db, { workspaceId: workspace.id, agentId: agent.id, agentKind: "orchestrator", meter: body.images ? "orchestrator_tokens" : "doc_extraction_tokens", usage, model: r.model, refType: "document", refId: doc.id });
    }
    // Letters that make no sense (old fonts in a PDF): the browser sends pictures of the pages instead.
    if (r?.unreadable && !body.images) return json(req, { status: "need_images", message: NOT_CLEAR });
    digest = mergeDigests([...(before ? [before] : []), ...(r ? [r.digest] : [])]);
    if (!last && !partly) { await set({ digest }); return json(req, { status: "more" }); }
    if (!hasFacts(digest)) return await fail(r?.unreadable ? "unreadable" : "nothing_found", r?.unreadable ? NOT_CLEAR : "I read this file but found nothing about your products, prices or business in it.");
  }
  await set({ status: "ready", error: null, digest, digest_summary: digest ? digestText(digest) : text, content_hash: whole ? hash : null, ...(text !== null ? { raw_text: text } : {}), pages: body.pages ?? null });
  log("documents-ingest", requestId, { agent: agent.id, pictures: body.images?.length ?? 0, chars: text?.length ?? 0, items: digest?.items.length ?? 0, unsure: digest?.items.filter((i) => i.unsure).length ?? 0, reused: Boolean(same), in: usage.input_tokens, out: usage.output_tokens });
  return json(req, { status: "ready", headline: digest ? `${headline(digest)}${partly ? ", but not every page could be read" : ""}` : "Read", document_id: doc.id });
});

const normalize = (t: string) => t.replace(/\r/g, "").replace(/\0/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
async function fingerprint(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}
