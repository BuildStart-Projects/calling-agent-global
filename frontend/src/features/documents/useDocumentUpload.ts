import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase, callFunction } from "@/lib/supabase";
import { isAcceptedDoc, prepareFile } from "./extract";

export type UploadItem = {
  key: string;
  filename: string;
  status: "uploading" | "reading" | "ready" | "failed";
  label: string;
  pct?: number;
  documentId?: string;
  headline?: string;
};

const MAX_MB = 10;
/** Pages read in one request: more would take the server too long. */
const PAGES_AT_ONCE = 3;
type Answer = { status: "ready" | "more" | "need_images" | "failed"; headline?: string; message?: string };

/** What the storage accepts as text, whatever the computer calls it. */
const mimeOf = (f: File) => (/\.(txt|csv|md)$/i.test(f.name) ? "text/plain" : f.type || "application/octet-stream");

/** Sends the text, or the pictures a few at a time. */
async function read(ids: { agent_id: string; document_id: string }, file: File, onProgress: (label: string, pct?: number) => void): Promise<Answer> {
  const f = await prepareFile(file, onProgress);
  const show = async (images: string[], keep = false): Promise<Answer> => {
    const parts = Math.ceil(images.length / PAGES_AT_ONCE);
    let r: Answer = { status: "failed" };
    for (let i = 0; i < parts; i++) {
      onProgress("Reading…", parts > 1 ? 70 + (i / parts) * 30 : undefined);
      r = await callFunction<Answer>("documents-ingest", { ...ids, images: images.slice(i * PAGES_AT_ONCE, (i + 1) * PAGES_AT_ONCE), part: i + 1, parts, pages: f.pages, ...(keep ? { keep } : {}) });
      if (r.status !== "more") break;
    }
    return r;
  };
  if (f.text === undefined) return show(f.images ?? []);
  onProgress("Reading…");
  const r = await callFunction<Answer>("documents-ingest", { ...ids, text: f.text, pages: f.pages, ...(f.images ? { more_pages: true } : {}) });
  if (r.status === "need_images" && f.asImages) return show(await f.asImages());
  return r.status === "more" && f.images ? show(f.images, true) : r;
}

export function useDocumentUpload(agentId: string | undefined, workspaceId: string | undefined) {
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);

  const patch = (key: string, p: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const add = useCallback(async (files: File[]) => {
    if (!agentId || !workspaceId) return;
    const failed = (file: File, label: string) => setItems((l) => [...l, { key: crypto.randomUUID(), filename: file.name, status: "failed", label }]);
    await Promise.all(files.slice(0, 5).map(async (file) => {
      if (!isAcceptedDoc(file)) return failed(file, "Use a PDF, photo, Word or text file");
      if (file.size > MAX_MB * 1024 * 1024) return failed(file, `Too large (max ${MAX_MB} MB)`);
      const key = crypto.randomUUID();
      setItems((l) => [...l, { key, filename: file.name, status: "uploading", label: "Uploading…" }]);
      try {
        const mime = mimeOf(file), path = `${workspaceId}/${agentId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const up = await supabase.storage.from("documents").upload(path, file, { contentType: mime });
        if (up.error) throw new Error("Couldn't upload this file. Please try again.");
        const { data: doc, error } = await supabase.from("documents")
          .insert({ agent_id: agentId, storage_path: path, filename: file.name, mime, size_bytes: file.size })
          .select("id").single();
        if (error) throw new Error("Couldn't upload this file. Please try again.");

        patch(key, { status: "reading", label: "Reading…", documentId: doc.id });
        const res = await read({ agent_id: agentId, document_id: doc.id }, file, (label, pct) => patch(key, { label, pct }));
        if (res.status !== "ready") patch(key, { status: "failed", label: res.message ?? "Couldn't read this file" });
        else patch(key, { status: "ready", label: res.headline ?? "Ready", headline: res.headline });
      } catch (e) {
        patch(key, { status: "failed", label: (e as Error).message || "Couldn't read this file" });
      }
    }));
    if (files.length > 5) failed(files[5]!, "Only 5 files at a time");
    void qc.invalidateQueries({ queryKey: ["knowledge", agentId] });
  }, [agentId, workspaceId, qc]);

  const remove = (key: string) => setItems((l) => l.filter((i) => i.key !== key));
  /** After sending: the read files are in the message, and she was told about the others. */
  const clearDone = () => setItems((l) => l.filter((i) => i.status === "uploading" || i.status === "reading"));
  const ready = items.filter((i) => i.status === "ready" && i.documentId).map((i) => ({ id: i.documentId!, filename: i.filename }));
  const failed = items.filter((i) => i.status === "failed").map((i) => i.filename);
  const busy = items.some((i) => i.status === "uploading" || i.status === "reading");

  return { items, add, remove, clearDone, ready, failed, busy };
}
