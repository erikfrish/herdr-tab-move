# Tab Move

Move a tab to another space without restarting it. Right-click a tab and pick a
space under **Move to**, drag the tab onto a space in the sidebar, or press
`ctrl-shift-m`. The terminals and agents in the tab keep running: same process,
same scrollback, split panes included. **New space** makes a space for the tab
in the folder it came from and asks for its name.

The core is one mod, `tab-move`, which holds the menu and the move itself. It
works with any tab bar and any sidebar: each needs a few lines, listed in
**Built from → Wiring it into your tab bar and sidebar**. The repo also has
them wired up on top of Herdr's own mods:

- `sheet-tabs-move` and `sheet-side-move`: the default `main` layout's
  `sheet-tabs` and `sheet-side` (Herdr 0.1.20 and later).
- `tabs-move` and `spaces-move`: the older stock `tabs` and `spaces` (0.1.18),
  still available for personal layouts.

If your layout uses one of those pairs, point its blocks at the wired copies.
If it uses others (Better Tabs, Space Folders, your own), install only
`tab-move` and add the lines to what you have.

## What you see

- **Right-click menu** (`tab-move`, a popup at the pointer, 230px wide): rows are
  31px tall, rounded 7px, on `popover`, in 12.8px text, each with a 14px
  `workspace-chrome` icon.
  - **Rename** (`square-pen`, its key shown on the right), **New tab** (`plus`),
    **Close** (`x`): the stock tab menu's own entries, so it can replace it.
  - A 1px `border` divider.
  - A dim 11.5px heading **Move to**, then every other space on this computer by
    name (`chevron-right`, unnamed shows `~`), then **New space**
    (`folder-plus`).
  - On a tab from another machine the heading reads "Tabs on other machines
    can't move yet." and no targets follow.
  - The list scrolls past 500px.
- **Key / palette** (`ctrl-shift-m`, "Move tab to space…"): the same menu as a
  260px dialog mid-window, for the shown tab.
- **Sidebar**: while a tab is dragged over a space row, that row gets a 1px
  `accent` border.
- The wired copies look exactly like the mods they come from: `sheet-tabs-move`
  and `sheet-side-move` like `sheet-tabs` and `sheet-side` 0.1.20,
  `tabs-move` and `spaces-move` like `tabs` and `spaces` 0.1.18. In the narrow
  sidebar rail the outlined drop target is the space's cell.

## How it behaves

- **Clicking a target** moves the tab there. The menu stays open (rows turn
  `dim`) until this screen shows the tab in its new space, then closes.
- **The shown tab follows**: moving the tab on screen (by menu, key or drag)
  then runs `space.select` on its new space and `tab.select` on it. Moving a
  tab that isn't shown leaves the screen as it was.
- **New space**: a space is appended with the source space's folder and no name,
  the tab goes there, then `space.rename` asks for a name.
- **A source space left empty** is removed, as when its last tab closes.
- **Keyboard in the menu**: up/down move the highlight, enter picks, escape
  closes.
- **Drag**: press a tab and drag. Released on another tab, it reorders as the
  tab bar always did. Released on a space row in the sidebar, it moves there.
  Released on its own space, a remote space or anywhere else, nothing happens.
- **Failure**: a toast "Can't move the tab" says why: the tab is gone, it's on
  a remote machine, or core's error.

## Built from

### `mods/tab-move/` (required)

`mod.json`:
`{"place":"none","title":"Move tab","overlay":{"width":260,"height":420}}`.
It is never placed in a layout; tab bars and sidebars open it with
`openOverlay`.

- **`move.js`** exports `refusal(tab)`, `targets(tab)` and
  `moveTab(tab, to | null, cx)`.
  - Herdr has no command to move a tab between spaces: `tab.move` only
    reorders inside one. `moveTab` rewrites this machine's layout document in
    herdr-core instead (doc `herdr-app`, which every Herdr screen follows).
  - It runs one `exec("sh", ["-c", SCRIPT, "sh", tab, to, newSpaceJson])`. The
    script pipes JSON-RPC `doc.get {name:"herdr-app"}` through `hc connect`.
    jq takes the tab object out of its space's `tabs` and appends it to the
    target's, then drops the source space if it has no tabs left. A new target
    is appended as `{id:"sp"+32 hex, name:"", folder:<source folder>, tabs:[]}`.
    The script then sends `doc.set {name, version, value}`.
  - When the answer has `error.data.kind == "conflict"` (another screen wrote
    first), it reads again, up to 5 tries.
  - Then each terminal in the tab gets `hc label <t> herdr.space=<to>`.
  - Finally `moveTab` polls `spaces()` every 100ms for up to 3s until the tab
    is there, and returns the target id, or null after a toast.
- **`main.js`** is the menu and takes three kinds of props:
  - `{tab, space}`: the menu for that tab.
  - none: the menu for the shown tab.
  - `{tab, to}`: moves at once, renders `div()` and closes. This is the drop
    path: `herdr-app check` refuses imports from another mod's folder, so other
    mods ask this one to move a tab.
  - The move runs in `cx.spawn` and calls `closeOverlay` only after it ends,
    because an overlay's tasks die with it.
  - If it finds itself docked in a layout (no `props().overlay`, e.g. after a
    `mod.open` key), it runs `layout.hide` on its own block.
- **Programs run**: `sh`, `jq`, `timeout`, `head` and `hc`. No network, and it
  reads no files.

### Wiring it into your tab bar and sidebar

The contract between the pieces is the shared key `"tab-move.drag"`, holding
`{tab, space, released?}`, plus the three ways of opening `tab-move`.

In the **tab bar** (the mod in the layout's `tabs` block):

1. **Right-click on a tab** opens the menu in place of the stock `menu` mod:
   ```js
   .on_mouse_down("right", (_e, cx) => { cx.stop_propagation();
     openOverlay({ mod: "tab-move", kind: "popup", width: 230,
       height: Math.min(520, 31 * (spaces().length + 3) + 60), props: { tab: tab.id, space: space.id } }); })
   ```
2. **Left press on a tab** offers it to the sidebar, next to whatever the bar
   already does on press:
   `setShared("tab-move.drag", { tab: tab.id, space: space.id })`.
3. **Release anywhere** marks it let go. Put this on the bar's root:
   ```js
   .on_window_mouse_up("left", () => {
     const d = shared("tab-move.drag");
     if (d && !d.released) setShared("tab-move.drag", { ...d, released: Date.now() });
   })
   ```
   If the bar cancels its own drag when the pointer leaves it, that's fine.
   Only the shared key has to survive, and it is set on press, not by the
   bar's drag.
4. **The key**: in `init`, a `nextCommand()` loop that opens the dialog on
   `<bar>.move`:
   ```js
   cx.spawn(async () => { for (;;) {
     if (String(await nextCommand()).split(".").pop() !== "move") continue;
     const space = spaces().find((s) => s.active), tab = space?.tabs.find((t) => t.active);
     if (tab) openOverlay({ mod: "tab-move", kind: "dialog", width: 260,
       height: Math.min(520, 31 * (spaces().length + 3) + 60), props: { tab: tab.id, space: space.id } });
   } });
   ```
   Then bind it in `keys.json` as `"global": {"ctrl-shift-m": "<bar>.move"}`
   and, if you like, add a palette entry in the bar's `mod.json`:
   `{"title":"Move tab to space…","command":"<bar>.move"}`. If the bar
   already runs a `nextCommand` loop, add a `move` branch to it.

In the **sidebar** (the mod listing spaces), four pieces:

```js
// Still held, or let go in the last 400ms: the tab bar may hear the release first.
const tabDrag = () => { const d = shared("tab-move.drag");
  return d && (!d.released || Date.now() - d.released < 400) ? d : null; };

dropTab(w, cx) {                        // w: a space from spaces()
  const d = tabDrag(); this.tabOver = null;
  if (!d || d.space === w.id || w.machine) return;
  setShared("tab-move.drag", null);
  openOverlay({ mod: "tab-move", kind: "popup", frame: "none", width: 1, height: 1, props: { tab: d.tab, to: w.id } });
  cx.notify();
}
hoverTab(w, e, cx) {                    // the row's on_window_mouse_move
  const b = e.bounds, p = e.position;
  const inside = e.pressed_button === "left" && !w.machine && b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  const over = inside ? w.id : this.tabOver === w.id ? null : this.tabOver;
  if (this.tabOver !== over) { this.tabOver = over; cx.notify(); }
}
releaseTab(cx) {
  const w = this.tabOver && spaces().find((s) => s.id === this.tabOver);
  if (w) this.dropTab(w, cx);
}
```

- On each space row:
  `.when(this.tabOver === w.id, el => el.border_1().border_color(t.accent))`
  and
  `.when(Boolean(tabDrag()), el => el.on_window_mouse_move((e, cx) => this.hoverTab(w, e, cx)))`.
- On the sidebar root: `.on_window_mouse_up("left", (_e, cx) => this.releaseTab(cx))`
  and a left `on_mouse_down` that clears a stale `"tab-move.drag"`.
- If the sidebar reorders spaces by drag, also skip the drop while its own
  drag is held (`spaces-move` and `sheet-side-move` check `this.pressed !== null`).

### `mods/sheet-tabs-move/` and `mods/sheet-side-move/` (optional)

Copies of `sheet-tabs` and `sheet-side` 0.1.20 with exactly the wiring above,
their own `mods/sheet-tabs-move/` asset paths and `sheet-side-move` overlay
names. `sheet-tabs-move` has the `sheet-tabs-move.move` command and the palette
entry; `keys.json` here binds it. In `sheet-side-move` the wiring is split the
way the mod is: the drop methods live on `SpaceList` (`spaces.js`, both the
open rows and the rail cells), the window mouse-up and the stale-drag clear on
the spaces part's root (`main.js`).

To use them, clone the default layout and point the clone's blocks at them:

```sh
herdr-app do layout.clone '{"name":"main","as":"my-main"}'
```

then in `layouts/my-main.json` change the four `"mod": "sheet-side"` blocks
(parts `top`, `spaces`, `agents`, `foot`) to `"sheet-side-move"` and the
`"mod": "sheet-tabs"` block to `"sheet-tabs-move"`. Herdr doesn't update
clones: after a Herdr update that changes `sheet-tabs` or `sheet-side`, take
the new copies and add the wiring again.

### `mods/tabs-move/` and `mods/spaces-move/` (optional)

These are copies of stock `tabs` and `spaces` 0.1.18 with exactly the wiring
above. `tabs-move` has its own `mods/tabs-move/win-*.svg` paths, the
`tabs-move.move` command and the palette entry. To use them, set the layout's
blocks to `"content": {"mod": "tabs-move"}` and
`"content": {"mod": "spaces-move"}`, in a layout the person owns, keeping each
block's id, size and `window_drag`, and bind `ctrl-shift-m` to
`tabs-move.move` instead (in a `"layout:<name>"` section of `keys.json` if
other layouts use another bar).

## Watch out

- **Only the core document moves a tab.** Changing a terminal's `herdr.space`
  label does not move a tab that is already placed; rewriting the document does,
  and the processes stay put. Don't use `terminal.park` or close-and-reopen,
  which restart them.
- **Use window events for the drop.** While a press that started in the tab bar
  is held, sidebar rows get no `on_mouse_move` or `on_mouse_up`. Use
  `on_window_mouse_move`, `on_window_mouse_up` and the bounds test. The tab bar
  may hear the release first, hence the 400ms grace.
- **Don't break reordering.** If the bar clears its "pressed tab" state in a
  window mouse-up, defer that one tick (`cx.spawn(async cx => { await
  cx.sleep(0); this.pressed = null; })`). It can run before the tab's own
  `on_mouse_up`, which needs that state to call `tab.move`.
- **Popups size to their content.** In the popup, `flex_1` on the list leaves
  it empty. Use `w_full()` on the root and `max_h(500)` on the list.
- **Keys and the palette must not use `mod.open {name:"tab-move"}`.** It can
  dock the mod as a panel in the layout. Use a command the tab bar catches
  with `nextCommand`.
- **The document goes through a pipe, not argv.** It is large, so jq runs on the
  core side of the pipe to stay under the argument-length limit.
- **Only local tabs move.** Tabs on remote machines are refused.
- **The drop target listens only once a drag has started.** Sidebar rows add
  `on_window_mouse_move` when `"tab-move.drag"` is set, which takes one
  redraw after the press. A drag let go faster than that (well under half a
  second) can land nowhere; at a hand's pace it is always in time.

## Done when

- Right-click a tab, then a space under Move to. The tab shows in that space and
  `hc get <terminal> --json` reports the same `pid` as before.
- A tab split in two moves with both panes.
- Moving the only tab out of a space removes that space.
- New space creates a space in the source folder, holds the tab and opens the
  rename prompt.
- Dragging a tab onto a sidebar space outlines the row and moves the tab on
  release; dragging it onto another tab still reorders.
- `ctrl-shift-m` and the palette's "Move tab to space…" open the menu for the
  shown tab.
- `herdr-app check` passes for `tab-move` and for each tab bar and sidebar
  that was wired.
