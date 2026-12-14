#!/usr/bin/env bash
# Build one synthetic project with the oldest tag in the range, so the fixture
# predates every feature measured. Then each tag reads an identical copy.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
TAGS="$HERE/tags"
BASE="$HERE/proj/base"
CLI="$TAGS/v0.9.47/bin/trellis.mjs"

rm -rf "$HERE/proj"
mkdir -p "$HERE/proj"

node "$CLI" init "$BASE" --name fixture >/dev/null

# The gate chain must be in order before G5 can be approved per task.
node "$CLI" gate G0 --approve --by human:fixture --dir "$BASE" >/dev/null
node "$CLI" gate G1 --approve --by architect:fixture --dir "$BASE" >/dev/null
node "$CLI" gate G2 --approve --by architect:fixture --dir "$BASE" >/dev/null
node "$CLI" gate G3 --approve --by human:fixture --dir "$BASE" >/dev/null

for i in $(seq 1 24); do
  id=$(printf 'T-%03d' "$i")
  node "$CLI" task add --dir "$BASE" \
    --title "Fixture task $i with a reasonably long title to make cards measurable" \
    --scope "mod$i/a.mjs,mod$i/b.mjs" \
    --acceptance "the fixture row $i is accepted by the synthetic check" \
    --verification "node -e \"process.exit(0)\"" \
    --by coordinator:fixture >/dev/null
done

# Adding rows changes the plan, which makes G3 stale; re-approve, then G4.
node "$CLI" gate G3 --approve --by human:fixture --dir "$BASE" >/dev/null
# G4 validates the task graph, so it can only be approved after the rows exist.
node "$CLI" gate G4 --approve --by coordinator:fixture --dir "$BASE" >/dev/null

# A quarter of the board is done with evidence and a task gate, so taskGates has
# entries and attention/next have something to say.
for i in $(seq 1 6); do
  id=$(printf 'T-%03d' "$i")
  node "$CLI" task claim "$id" --by executor:fixture --dir "$BASE" >/dev/null
  node "$CLI" evidence add --dir "$BASE" --task "$id" --kind test \
    --uri "logs/$id.log" --verdict pass --by verifier:fixture >/dev/null
  node "$CLI" task report "$id" --state done --by executor:fixture --dir "$BASE" >/dev/null
  node "$CLI" gate G5 --task "$id" --approve --by reviewer:fixture --dir "$BASE" >/dev/null
done

for i in $(seq 1 20); do
  kind=$([ $((i % 3)) -eq 0 ] && echo decision || echo gap)
  node "$CLI" record add --dir "$BASE" --kind "$kind" --severity "$([ $((i % 4)) -eq 0 ] && echo high || echo medium)" \
    --text "Fixture record $i: a settled conclusion with enough prose that the 160-character clamp actually bites when a list returns summaries instead of full text." \
    --from "$(printf 'T-%03d' $((i % 24 + 1)))" --by reviewer:fixture >/dev/null
done

echo "built $BASE"
du -sh "$BASE"
