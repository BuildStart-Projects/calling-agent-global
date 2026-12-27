// An in-memory stand-in for the Supabase client, for tests and the prompt check. Supports what the shared modules use:
// simple filters, order/limit, single/maybeSingle, insert/update/upsert/delete and rpc (functions you pass in).
type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;

export function fakeDb(tables: Tables, rpc: Record<string, (args: any) => unknown> = {}) {
  let ids = 0;
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const tests: Array<(r: Row) => boolean> = [];
    const orders: Array<[string, boolean]> = [];
    let max = Infinity, op: "select" | "insert" | "update" | "upsert" | "delete" = "select", payload: any, conflict = "id", head = false;
    const at = (r: Row, k: string) => r[k];
    const run = () => {
      const match = () => rows().filter((r) => tests.every((t) => t(r)));
      if (op === "insert" || op === "upsert") {
        const out = (Array.isArray(payload) ? payload : [payload]).map((v: Row) => {
          const keys = conflict.split(",");
          const old = op === "upsert" ? rows().find((r) => keys.every((k) => r[k] !== undefined && r[k] === v[k])) : undefined;
          if (old) return Object.assign(old, v);
          const row = { id: `id-${++ids}`, created_at: new Date().toISOString(), ...(table === "catalog_items" || table === "faqs" ? { active: true, in_calling: true, in_messaging: true } : {}), ...v };
          rows().push(row);
          return row;
        });
        return out;
      }
      if (op === "update") return match().map((r) => Object.assign(r, payload));
      if (op === "delete") { const gone = match(); tables[table] = rows().filter((r) => !gone.includes(r)); return gone; }
      const found = [...match()];
      for (const [k, asc] of [...orders].reverse()) found.sort((a, b) => (at(a, k) === at(b, k) ? 0 : (at(a, k) > at(b, k) ? 1 : -1) * (asc ? 1 : -1)));
      return structuredClone(found.slice(0, max)); // a real database gives copies
    };
    const test = (f: (r: Row) => boolean) => { tests.push(f); return q; };
    const q: any = {
      select: (_c?: string, o?: { head?: boolean }) => { head = Boolean(o?.head); return q; },
      insert: (v: any) => { op = "insert"; payload = v; return q; },
      update: (v: any) => { op = "update"; payload = v; return q; },
      upsert: (v: any, o?: { onConflict?: string }) => { op = "upsert"; payload = v; conflict = o?.onConflict ?? (v?.agent_id && !v?.id ? "agent_id" : "id"); return q; },
      delete: () => { op = "delete"; return q; },
      eq: (k: string, v: unknown) => test((r) => at(r, k) === v),
      neq: (k: string, v: unknown) => test((r) => at(r, k) !== v),
      in: (k: string, v: unknown[]) => test((r) => v.includes(at(r, k))),
      is: (k: string, v: unknown) => test((r) => (at(r, k) ?? null) === v),
      not: (k: string, o: string, v: unknown) => test((r) => (o === "is" ? (at(r, k) ?? null) !== v : true)),
      gte: (k: string, v: any) => test((r) => at(r, k) >= v), gt: (k: string, v: any) => test((r) => at(r, k) > v),
      lte: (k: string, v: any) => test((r) => at(r, k) <= v), lt: (k: string, v: any) => test((r) => at(r, k) < v),
      or: () => q,
      order: (k: string, o?: { ascending?: boolean }) => { orders.push([k, o?.ascending !== false]); return q; },
      limit: (n: number) => { max = n; return q; },
      single: () => { const r = run()[0]; return Promise.resolve({ data: r ?? null, error: r ? null : { message: "no rows" } }); },
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      then: (ok: any, no: any) => { const r = run(); return Promise.resolve({ data: head ? null : r, count: r.length, error: null }).then(ok, no); },
    };
    return q;
  };
  // The two history functions of the database (tested for real in supabase/tests/database/history.test.sql).
  const own: Record<string, (args: any) => unknown> = {
    set_agent_fields: ({ p_agent, p_fields }) => {
      const bp = tables.agent_blueprints!.find((r) => r.agent_id === p_agent)!;
      bp.data = structuredClone(bp.data ?? {}); bp.field_meta = structuredClone(bp.field_meta ?? {}); bp.pending_compile = true;
      return p_fields.map(({ path, value, meta }: any) => {
        const keys = path.split("."), last = keys.pop(), before = path.split(".").reduce((o: any, k: string) => o?.[k], bp.data) ?? null, was = bp.field_meta[path] ?? null;
        if (value == null || value === "") { const o = keys.reduce((x: any, k: string) => x?.[k], bp.data); if (o) delete o[last]; }
        else keys.reduce((x: any, k: string) => (x[k] ??= {}), bp.data)[last] = structuredClone(value);
        if (meta == null) delete bp.field_meta[path]; else bp.field_meta[path] = meta;
        return { path, before, meta: was };
      });
    },
    record_agent_changes: ({ p_agent, p_by, p_summary, p_changes, p_skill }) => {
      const bp = tables.agent_blueprints!.find((r) => r.agent_id === p_agent)!, id = `v-${bp.version = (bp.version ?? 0) + 1}`;
      bp.pending_compile = true;
      (tables.agent_blueprint_versions ??= []).push({ id, agent_id: p_agent, version: bp.version, changed_by: p_by, change_summary: p_summary, changes: structuredClone(p_changes), skill_key: p_skill, created_at: new Date().toISOString() });
      return id;
    },
  };
  rpc = { ...own, ...rpc };
  return {
    from,
    rpc: (name: string, args: any) => Promise.resolve(rpc[name] ? { data: rpc[name]!(args), error: null } : { data: null, error: { message: `no rpc ${name}` } }),
  } as any;
}
