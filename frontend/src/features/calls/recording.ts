import { format } from "date-fns";
import { supabase } from "@/lib/supabase";

/** Where the browser can load a call's recording from (a short-lived link, or a blob: URL), or null if there is none. */
export async function recordingUrl(callId: string): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const base = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/recording-proxy?call_id=${callId}`;
  const headers = { Authorization: `Bearer ${session?.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY };
  const res = await fetch(base, { headers });
  if (res.ok && res.headers.get("content-type")?.includes("application/json")) return (await res.json()).url ?? null;
  if (res.ok) return URL.createObjectURL(await res.blob());
  return null;
}

/** Saves the recording on the user's device as an MP3. Throws when it can't be loaded or converted. */
export async function downloadRecording(callId: string, fileName: string): Promise<void> {
  const src = await recordingUrl(callId); // always a new link: the one used for playing may have expired
  if (!src) throw new Error("Recording not available");
  let wav: ArrayBuffer;
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Recording download failed (${res.status})`);
    wav = await res.arrayBuffer();
  } finally {
    if (src.startsWith("blob:")) URL.revokeObjectURL(src);
  }
  const url = URL.createObjectURL(await toMp3(wav));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // some phones start saving a moment after the click
}

/** "call-Nimal-Perera-2026-12-30-1412.mp3" */
export function recordingFileName(who: string | null | undefined, startedAt: string | null): string {
  const name = (who ?? "").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return ["call", name, startedAt ? format(new Date(startedAt), "yyyy-MM-dd-HHmm") : ""].filter(Boolean).join("-") + ".mp3";
}

function toMp3(wav: ArrayBuffer): Promise<Blob> {
  const worker = new Worker(new URL("./mp3.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<{ mp3?: Blob; error?: string }>) => e.data.mp3 ? resolve(e.data.mp3) : reject(new Error(e.data.error));
    worker.onerror = () => reject(new Error("The MP3 converter could not start"));
    worker.postMessage(wav, [wav]);
  }).finally(() => worker.terminate());
}
