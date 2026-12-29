import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Check, ChevronsUpDown, Loader2, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { callFunction } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LoadError } from "@/components/common/LoadError";
import { SetupShell, setupPath } from "@/features/setup/SetupShell";
import { useCatalogs, useChannelConfigs, type ChannelConfig } from "@/features/setup/hooks";
import { useChanges, type ChangeInput } from "@/features/knowledge/useChanges";
import { useAgentKnowledge } from "@/features/knowledge/useAgentKnowledge";
import { useAuth } from "@/features/auth/AuthProvider";

const STYLES: Array<{ key: ChannelConfig["persona_style"]; label: string; hint: string }> = [
  { key: "friendly", label: "Friendly & warm", hint: "A natural smile in the voice" },
  { key: "professional", label: "Professional & calm", hint: "Clear and composed" },
  { key: "energetic", label: "Energetic & upbeat", hint: "Positive, never loud" },
  { key: "reassuring", label: "Gentle & reassuring", hint: "Patient and kind" },
];
const FILTERS = ["all", "warm", "clear", "energetic", "deep", "professional"] as const;
const GRADIENTS = ["from-emerald-400 to-lime-300", "from-green-600 to-emerald-400", "from-lime-400 to-green-500", "from-teal-500 to-green-400", "from-green-700 to-lime-400"];

/** Same counting rules as the server: for scripts without spaces (Japanese, Chinese, Thai…) ~3 characters = 1 word. */
function words(text: string, locale: string) {
  if (/^(ja|zh|th|lo|km|my|bo)\b/i.test(locale)) return Math.ceil([...text].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length / 3);
  try { return [...new Intl.Segmenter(locale, { granularity: "word" }).segment(text)].filter((s) => s.isWordLike).length; }
  catch { return text.trim().split(/\s+/).filter(Boolean).length; }
}

const TEXTS = ["greeting", "callback_greeting", "missed_call_message"] as const;
type TextKey = (typeof TEXTS)[number];
type Edits = { language?: string; voice?: string; style?: ChannelConfig["persona_style"]; adapt?: boolean; office?: boolean } & Partial<Record<TextKey, string>>;

/** Her voice and language: step 3 of setup, and the Voice tab of the agent page. */
export function VoiceEditor({ agentId: id, inSetup }: { agentId: string; inSetup: boolean }) {
  const navigate = useNavigate();
  const lists = useCatalogs(), configs = useChannelConfigs(id, true), catalogs = lists.data, cfg = configs.data;
  const { data: k } = useAgentKnowledge(id);
  const { isLocal } = useAuth();
  const { save } = useChanges(id);
  const calling = cfg?.calling;

  // Only what was changed here; everything else shows what is saved now, also when the chat has just changed it.
  const [edits, setEdits] = useState<Edits>({});
  const edit = (e: Edits) => setEdits((now) => ({ ...now, ...e }));
  const language = edits.language ?? calling?.language, voice = edits.voice ?? (calling && (calling.voice_name ?? "Aoede"));
  const style = edits.style ?? calling?.persona_style ?? "friendly", adapt = edits.adapt ?? calling?.adapt_language ?? true;
  const office = edits.office ?? calling?.office_sound ?? false;
  const text = (k: TextKey) => edits[k] ?? calling?.[k] ?? "";
  const [sample, setSample] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [playing, setPlaying] = useState<string | null>(null);
  const [loadingVoice, setLoadingVoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false), [confirm, setConfirm] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [translating, setTranslating] = useState(false);
  const translateSeq = useRef(0);
  const defaultSample = useRef("");
  const initialTranslated = useRef(false);

  const businessName = k?.blueprint.business?.name ?? "our business";
  useEffect(() => {
    if (sample) return;
    const text = `Hi! Thanks for calling ${businessName}. How can I help?`.split(/\s+/).slice(0, 10).join(" ");
    defaultSample.current = text;
    setSample(text);
  }, [businessName, sample]);

  /** Translates the preview text into `lang` (uses a little AI credit). Results are reused for this session. */
  const translateSample = async (lang: string, text: string) => {
    const t = text.trim();
    if (!t) return;
    const key = `bs.previewTr|${lang}|${t}`;
    const cached = sessionStorage.getItem(key);
    if (cached) { setSample(cached); return; }
    const seq = ++translateSeq.current;
    setTranslating(true);
    try {
      const res = await callFunction<{ text: string }>("voice-preview", { action: "translate", language: lang, text: t, agent_id: id });
      if (seq !== translateSeq.current) return; // a newer language was picked meanwhile
      sessionStorage.setItem(key, res.text);
      sessionStorage.setItem(`bs.previewTr|${language ?? ""}|${res.text}`, t); // switching back restores the original for free
      setSample(res.text);
    } catch (e) {
      if (seq === translateSeq.current) toast.error((e as Error).message || "Couldn't translate the preview text. You can type it yourself.");
    } finally {
      if (seq === translateSeq.current) setTranslating(false);
    }
  };
  const onLanguageChange = (lang: string) => {
    if (lang === language) return;
    edit({ language: lang });
    void translateSample(lang, sample);
  };
  // The default greeting is written in English; translate it once if the agent's language is different.
  useEffect(() => {
    if (initialTranslated.current || !language || !sample || sample !== defaultSample.current) return;
    initialTranslated.current = true;
    if (!language.toLowerCase().startsWith("en")) void translateSample(language, sample);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, sample]);

  const wc = words(sample, language ?? "en");
  // ElevenLabs voices (Hasini) are for local accounts only; when available, local accounts see only those.
  const elVoices = useMemo(() => (isLocal ? (catalogs?.voices ?? []).filter((v) => v.tags.includes("elevenlabs")) : []), [catalogs, isLocal]);
  const voices = useMemo(() => elVoices.length ? elVoices
    : (catalogs?.voices ?? []).filter((v) => !v.tags.includes("elevenlabs") && (filter === "all" || v.tags.includes(filter))), [catalogs, filter, elVoices]);
  useEffect(() => {
    if (elVoices.length && voice && !elVoices.some((v) => v.name === voice)) edit({ voice: elVoices[0].name });
  }, [elVoices, voice]);
  const langLabel = catalogs?.languages.find((l) => l.code === language);

  const play = async (name: string) => {
    if (playing === name) { audio.current?.pause(); setPlaying(null); return; }
    if (translating) return;
    if (wc === 0 || wc > 10) { toast.error("Use up to 10 words for the preview."); return; }
    audio.current?.pause();
    setLoadingVoice(name);
    try {
      const res = await callFunction<{ url: string }>("voice-preview", { voice: name, language, style, text: sample, agent_id: id });
      const a = new Audio(res.url);
      audio.current = a;
      a.onended = () => setPlaying(null);
      await a.play();
      setPlaying(name);
    } catch (e) {
      toast.error((e as Error).message || "Preview unavailable for this language. Try another.");
    } finally {
      setLoadingVoice(null);
    }
  };
  useEffect(() => () => audio.current?.pause(), []);

  const languageChanged = calling && language !== calling.language;
  const onSave = async () => {
    if (!language || !voice || !calling) return;
    setSaving(true);
    const set = (key: string, value: unknown): ChangeInput => ({ target: "channel", key: `calling.${key}`, value });
    const ok = await save([
      set("language", language), set("voice_name", voice), set("persona_style", style), set("adapt_language", adapt),
      ...(edits.office !== undefined ? [set("office_sound", office)] : []),
      // Changing the language clears the texts so they're written again in the new one.
      ...(languageChanged ? [...TEXTS, "off_topic_reply"].map((key) => set(key, null)) : TEXTS.filter((key) => edits[key] !== undefined).map((key) => set(key, text(key).trim() || null))),
    ], "Voice saved");
    if (ok) { await configs.refetch(); setEdits({}); }
    if (ok && inSetup) {
      // Writes the greeting and the other short texts. If the AI can't be reached, standard ones are used.
      await callFunction("agent-compile", { agent_id: id }).catch(() => undefined);
      navigate(setupPath(id, "test"));
    }
    setSaving(false);
  };
  const live = k?.agent.status === "live";
  const title = "How should she sound?", description = "Pick the language callers hear first and the voice that fits your business. Tap play to hear each one.";
  const button = <Button size="lg" onClick={() => (live && !inSetup ? setConfirm(true) : void onSave())} disabled={saving || !calling || !catalogs}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{inSetup ? "Continue" : "Save"}</Button>;
  const frame = (body: React.ReactNode) => inSetup
    ? <SetupShell agentId={id} step="voice" title={title} description={description} main={button}>{body}</SetupShell>
    : (
      <div className="mx-auto max-w-4xl">
        <p className="mb-6 text-sm text-muted-foreground">{description}</p>
        {body}
        <div className="sticky bottom-16 -mx-4 mt-8 flex justify-end border-t bg-background/95 px-4 py-3 backdrop-blur sm:bottom-0">{button}</div>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Change how she sounds?</AlertDialogTitle><AlertDialogDescription>Callers hear this from the next call.{languageChanged ? " Her greeting and messages are written again in the new language." : ""} You can undo it.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => void onSave()}>Change it</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );

  if ((configs.isError && !cfg) || (lists.isError && !catalogs)) return frame(<LoadError what="the voices" onRetry={() => { void configs.refetch(); void lists.refetch(); }} />);
  if (!calling || !catalogs) return frame(<Skeleton className="h-96 rounded-2xl" />);

  return frame(
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <Label>Default language</Label>
          <LanguagePicker value={language} onChange={onLanguageChange} languages={catalogs.languages} />
          <label className="flex items-start gap-3 pt-2 text-sm">
            <Switch checked={adapt} onCheckedChange={(v) => edit({ adapt: v })} className="mt-0.5" />
            <span><span className="font-medium">Follow the caller's language</span><br /><span className="text-muted-foreground">Starts in {langLabel?.label ?? "your language"}, switches if the caller speaks another.</span></span>
          </label>
        </div>
        <div className="space-y-2">
          <Label htmlFor="sample">Preview text <span className={cn("ml-1 tabular", wc > 10 ? "text-destructive" : "text-muted-foreground")}>{wc}/10 words</span></Label>
          <div className="relative">
            <Input id="sample" value={sample} onChange={(e) => { translateSeq.current++; setTranslating(false); setSample(e.target.value); }} maxLength={120} aria-invalid={wc > 10} disabled={translating} className={cn(translating && "pr-10")} />
            {translating && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-label="Translating" />}
          </div>
          <p className="text-xs text-muted-foreground">{translating ? `Translating into ${langLabel?.label ?? "the selected language"}…` : `Translated into ${langLabel?.label ?? "the selected language"} automatically when you change language. You can edit it.`}</p>
        </div>
      </div>

      <div className="mt-8">
        <Label>Speaking style</Label>
        <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {STYLES.map((s) => (
            <button key={s.key} onClick={() => edit({ style: s.key })} className={cn("rounded-xl border p-3 text-left transition-colors", style === s.key ? "border-brand-500 bg-accent" : "hover:bg-muted")}>
              <p className="text-sm font-medium">{s.label}</p>
              <p className="text-xs text-muted-foreground">{s.hint}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>Voice</Label>
          {!elVoices.length && <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={cn("rounded-full px-3 py-1 text-xs capitalize", filter === f ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}>{f}</button>
            ))}
          </div>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {voices.map((v, i) => {
            const selected = voice === v.name;
            return (
              <motion.div key={v.name} layout className={cn("group relative flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors", selected ? "border-brand-500 ring-2 ring-brand-500/30" : "hover:border-brand-500/40")}>
                <button onClick={() => edit({ voice: v.name })} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-pressed={selected}>
                  <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-semibold text-white", GRADIENTS[i % GRADIENTS.length])}>{v.display_name[0]}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{v.display_name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{v.descriptor}</span>
                  </span>
                </button>
                <button onClick={() => play(v.name)} aria-label={`Play ${v.display_name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted transition-colors hover:bg-brand-500 hover:text-white">
                  {loadingVoice === v.name ? <Loader2 className="h-4 w-4 animate-spin" /> : playing === v.name ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                {selected && <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-brand-600" />}
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Only her local voice can have it. */}
      {elVoices.length > 0 && (
        <label className="mt-8 flex items-start gap-3 rounded-xl border p-4 text-sm">
          <Switch checked={office} onCheckedChange={(v) => edit({ office: v })} className="mt-0.5" />
          <span><span className="font-medium">Office background sound</span><br /><span className="text-muted-foreground">Callers hear a soft, distant office behind her during the whole call.</span></span>
        </label>
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="greet">Greeting when answering</Label>
          <Textarea id="greet" value={text("greeting")} onChange={(e) => edit({ greeting: e.target.value })} rows={3} maxLength={600} placeholder="Leave empty and we'll write it in your language" />
          <p className="text-xs text-muted-foreground">A customer calls her.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="callback">Greeting when calling back</Label>
          <Textarea id="callback" value={text("callback_greeting")} onChange={(e) => edit({ callback_greeting: e.target.value })} rows={3} maxLength={600} placeholder="Leave empty and we'll write it in your language" />
          <p className="text-xs text-muted-foreground">She calls the customer, for example after a missed call.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="missed">WhatsApp message after a missed call</Label>
          <Textarea id="missed" value={text("missed_call_message")} onChange={(e) => edit({ missed_call_message: e.target.value })} rows={3} maxLength={600} placeholder="Leave empty and we'll write it in your language" />
        </div>
      </div>
    </>,
  );
}

function LanguagePicker({ value, onChange, languages }: { value?: string; onChange: (v: string) => void; languages: Array<{ code: string; label: string; native_label: string }> }) {
  const [open, setOpen] = useState(false);
  const current = languages.find((l) => l.code === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className="h-11 w-full justify-between font-normal">
          {current ? <span>{current.native_label} <span className="text-muted-foreground">· {current.label}</span></span> : "Select a language"}
          <ChevronsUpDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search languages…" />
          <CommandList>
            <CommandEmpty>No language found.</CommandEmpty>
            <CommandGroup>
              {languages.map((l) => (
                <CommandItem key={l.code} value={`${l.label} ${l.native_label} ${l.code}`} onSelect={() => { onChange(l.code); setOpen(false); }}>
                  <Check className={cn("mr-2 h-4 w-4", value === l.code ? "opacity-100" : "opacity-0")} />
                  {l.native_label} <span className="ml-1 text-muted-foreground">· {l.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
