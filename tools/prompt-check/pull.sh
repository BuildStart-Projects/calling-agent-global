#!/usr/bin/env bash
# Saves what every agent's prompt is built from (read-only) to a folder OUTSIDE git: it holds customers' business data.
#   ./tools/prompt-check/pull.sh ../prompt-reference
# Reads only the supabase3 database, inside a read-only transaction. No keys or passwords are read.
set -euo pipefail
OUT="${1:?folder outside git}"; HOST="${HOST:-root@178.104.127.220}"
mkdir -p "$OUT"; chmod 700 "$OUT"
if git -C "$OUT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "Refusing: $OUT is inside a git repository" >&2; exit 1; fi
SQL=$(cat <<'S'
begin read only;
select json_build_object(
  'agents', (select json_agg(a order by a.created_at) from agents a),
  'agent_blueprints', (select json_agg(json_build_object('agent_id', b.agent_id, 'data', b.data)) from agent_blueprints b),
  'catalog_items', (select json_agg(c order by c.sort, c.created_at) from catalog_items c),
  'faqs', (select json_agg(f order by f.sort, f.created_at) from faqs f),
  'availability_rules', (select json_agg(r order by r.weekday, r.start_time) from availability_rules r),
  'booking_settings', (select json_agg(s) from booking_settings s),
  'channel_configs', (select json_agg(c) from channel_configs c),
  'workspaces', (select json_agg(json_build_object('id', w.id, 'market', w.market, 'plan_id', w.plan_id, 'locale', w.locale, 'timezone', w.timezone, 'currency', w.currency)) from workspaces w),
  'plans', (select json_agg(json_build_object('id', p.id, 'limits', p.limits)) from plans p),
  'languages', (select json_agg(json_build_object('code', l.code, 'label', l.label)) from languages l),
  'prompt_templates', (select json_agg(json_build_object('key', t.key, 'version', t.version, 'body', t.body, 'active', t.active) order by t.key) from prompt_templates t where t.active),
  'platform_settings', (select json_agg(json_build_object('key', s.key, 'value', s.value)) from platform_settings s where s.key in ('elevenlabs','models')),
  'elevenlabs_agents', (select json_agg(e) from elevenlabs_agents e),
  'elevenlabs_tools', (select json_agg(e) from elevenlabs_tools e),
  'local_state', (select json_object_agg(w.id, local_state(w.id)) from workspaces w where w.market = 'local')
);
rollback;
S
)
ssh -o BatchMode=yes "$HOST" 'docker exec -i supabase3-db-1 psql -U postgres -qAt -v ON_ERROR_STOP=1' <<<"$SQL" > "$OUT/data.json"
chmod 600 "$OUT/data.json"
echo "Saved $OUT/data.json ($(stat -c %s "$OUT/data.json") bytes)"
