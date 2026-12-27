#!/usr/bin/env bash
# All checks that need no database, network or AI: type checks, unit tests, the exact-copy test of the six made-up agents
# and, when a saved reference exists outside git, the comparison with every real agent.
#   ./tools/test.sh [folder with the saved reference]
set -uo pipefail
cd "$(dirname "$0")/.."
DENO="${DENO:-$(command -v deno || echo "$HOME/.deno/bin/deno")}"; C=(--config supabase/functions/deno.json); REF="${1:-../prompt-reference}"
export NO_COLOR=1
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
"$DENO" check "${C[@]}" supabase/functions/*/index.ts $(find supabase/functions/_shared supabase/tests tools -name '*.ts' -not -path '*/engine-mock/*') >"$T/types" 2>&1 & A=$!
"$DENO" test -A --deny-net "${C[@]}" supabase/functions/ $(find supabase/tests -name '*_test.ts') >"$T/tests" 2>&1 & B=$!
if [ -f "$REF/reference.json" ]; then "$DENO" run -A --deny-net "${C[@]}" tools/prompt-check/check.ts compare "$REF" >"$T/compare" 2>&1 & P=$!; else P=""; fi
bad=0
wait $A && echo "types: ok" || { bad=1; echo "types: FAILED"; grep -v '^Check ' "$T/types" | tail -60; }
wait $B && echo "tests: $(grep -E 'passed' "$T/tests" | tail -1)" || { bad=1; echo "tests: FAILED"; grep -vE '\.\.\. ok|^running' "$T/tests" | tail -80; }
if [ -n "$P" ]; then wait $P; r=$?; echo "real agents:"; tail -${LINES_SHOWN:-40} "$T/compare"; [ $r -eq 0 ] || bad=1; fi
exit $bad
