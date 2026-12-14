// Moves a tab, with every pane and terminal in it, to another space without
// restarting anything: the tab's subtree goes from one space to another in this
// machine's layout document ("herdr-app" in core), which every Herdr screen
// follows. Herdr has no command for this (tab.move only reorders inside a space).
// The terminals' herdr.space labels follow, so a later adoption puts them in the
// same place. A space left without tabs goes, as when its last tab closes.
//
// The document is rewritten in sh + jq on the core side of the pipe, so its
// size never meets the argument-length limit; a write that lost a race with
// another screen (version conflict) reads again and retries.

import { exec, spaces, notify, run } from "herdr";

const SCRIPT = String.raw`
set -eu
tab=$1 to=$2 new=$3
get='{"jsonrpc":"2.0","id":1,"method":"doc.get","params":{"name":"herdr-app"}}'
res=
for try in 1 2 3 4 5; do
  req=$(printf '%s\n' "$get" | timeout 5 hc connect | head -n 1 | jq -ce --arg tab "$tab" --arg to "$to" --argjson new "$new" '
    .result as $r
    | ($r.value.spaces | map(select(any(.tabs[]; .id == $tab)))[0] // error("tab not found")) as $src
    | ($src.tabs[] | select(.id == $tab)) as $t
    | if $src.id == $to then error("tab is already there") else . end
    | $r.value
    | .spaces |= map(.tabs |= map(select(.id != $tab)))
    | (if $new == null then . else .spaces += [$new + {id: $to, tabs: []}] end)
    | if any(.spaces[]; .id == $to) then . else error("space not found") end
    | .spaces |= map(if .id == $to then .tabs += [$t] else . end)
    | .spaces |= map(select(.id != $src.id or (.tabs | length) > 0))
    | {jsonrpc: "2.0", id: 2, method: "doc.set", params: {name: "herdr-app", version: $r.version, value: .}}')
  res=$(printf '%s\n' "$req" | timeout 5 hc connect | head -n 1)
  if printf '%s' "$res" | jq -e '.result' >/dev/null; then
    printf '%s' "$req" | jq -r --arg tab "$tab" '.params.value.spaces[].tabs[] | select(.id == $tab) | .. | objects | .terminal? | strings' |
      while read -r t; do hc label "$t" "herdr.space=$to" >/dev/null; done
    exit 0
  fi
  printf '%s' "$res" | jq -e '.error.data.kind == "conflict"' >/dev/null || break
done
printf '%s' "$res" | jq -r '.error.message // .' >&2
exit 1
`;

const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");

// Why a tab can't go anywhere from where it is, or null.
export function refusal(tabId) {
  const src = spaces().find((s) => s.tabs.some((t) => t.id === tabId));
  if (!src) return "The tab is gone.";
  if (src.machine) return "Tabs on other machines can't move yet.";
  return null;
}

// Spaces the tab can go to: this computer's, other than its own.
export function targets(tabId) {
  const src = spaces().find((s) => s.tabs.some((t) => t.id === tabId));
  return spaces().filter((s) => !s.machine && s.id !== src?.id);
}

// `to`: a space id, or null for a new space (in the source space's folder).
// `cx`: an async context, to wait until this screen shows the tab there.
// Returns the target space id, or null after a toast saying why not.
export async function moveTab(tabId, to, cx) {
  const fail = (body, level = "error") => { notify({ title: "Can't move the tab", body, level }); return null; };
  const why = refusal(tabId);
  if (why) return fail(why, "warning");
  const src = spaces().find((s) => s.tabs.some((t) => t.id === tabId));
  // The tab on screen stays on screen: after the move its new space shows, with it selected.
  const shown = src.active && src.tabs.some((t) => t.id === tabId && t.active);
  const id = to ?? `sp${hex(32)}`;
  const fresh = to ? "null" : JSON.stringify({ name: "", folder: src.folder ?? "" });
  let r;
  try { r = await exec("sh", ["-c", SCRIPT, "sh", tabId, id, fresh]); }
  catch (e) { return fail(String(e?.message ?? e)); }
  if (r.code !== 0) return fail((r.stderr || r.stdout).trim());
  for (let i = 0; i < 30 && !spaces().find((s) => s.id === id)?.tabs.some((t) => t.id === tabId); i++) await cx.sleep(100);
  if (shown) { run("space.select", { id }); run("tab.select", { id: tabId }); }
  return id;
}
