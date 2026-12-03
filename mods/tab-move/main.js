// The tab's right-click menu, with somewhere to move it: the tab menu's own
// Rename / New tab / Close, then every other space on this computer and a new
// one. Props: {tab, space} (tabs-move' right-click); without them (the palette,
// a key) it acts on the shown tab. A move into a new space asks for its name.
// With {tab, to} (a tab dropped on a space in spaces-move) it moves the tab
// at once, draws nothing and closes: mods can't import each other's files, so
// this mod is the one place that moves tabs.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, run, closeOverlay, props, theme, keys, layout, checking } from "herdr";
import { moveTab, targets, refusal } from "./move.js";

const docked = (node) => node?.content?.mod === "tab-move" ? node : (node?.children ?? []).map(docked).find(Boolean);

function subject() {
  const p = props() ?? {};
  if (p.tab) return { tab: p.tab, space: p.space };
  const space = spaces().find((s) => s.active);
  return { tab: space?.tabs.find((t) => t.active)?.id, space: space?.id };
}

// [label, icon, action] rows; a null row is a divider, a string row a heading.
function rows({ tab, space }) {
  if (!tab) return [];
  const why = refusal(tab);
  return [
    ["Rename", "square-pen", () => run("tab.rename", { id: tab })],
    ["New tab", "plus", () => run("tab.new", { space })],
    ["Close", "x", () => run("tab.close", { id: tab })],
    null,
    why ? why : "Move to",
    ...(why ? [] : [
      ...targets(tab).map((s) => [s.name || "~", "chevron-right", (cx) => moveTab(tab, s.id, cx)]),
      ["New space", "folder-plus", async (cx) => {
        const id = await moveTab(tab, null, cx);
        if (id) run("space.rename", { id });
      }],
    ]),
  ];
}

const shortcut = (name) => keys().find((b) => b.section === "global" && b.action === name)?.keys ?? "";

export default class TabMove extends View {
  init(_props, cx) {
    this.at = 0;
    this.busy = false;
    this.handle = cx.focus_handle();
    const p = props() ?? {};
    // Only an overlay: a copy docked in a layout (an old `mod.open` key did that) hides its block.
    const block = !p.overlay && !checking() && docked(layout());
    if (block) run("layout.hide", { id: block.id });
    else if (p.to) this.choose([null, null, (cx) => moveTab(p.tab, p.to, cx)], cx);
    else this.handle.focus();
  }

  choose(row, cx) {
    if (!row || this.busy) return;
    this.busy = true;
    cx.notify();
    // The move finishes before the popup goes: its task ends with the popup.
    cx.spawn(async (cx) => {
      try { await row[2](cx); } finally { closeOverlay(props()?.overlay); }
    });
  }

  render(cx) {
    if (props()?.to) return div();
    const t = theme();
    const list = rows(subject());
    const live = list.filter(Array.isArray);
    const at = Math.min(this.at, live.length - 1);
    return v_flex()
      .id("tab-move")
      .track_focus(this.handle)
      // A pointer popup sizes to its content: nothing here may wait for its height.
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (at + 1) % live.length;
        else if (e.key === "up") this.at = (at + live.length - 1) % live.length;
        else if (e.key === "enter") this.choose(live[at], cx);
        else if (e.key === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .child(v_flex().id("tab-move-rows").max_h(500).overflow_y_scrollbar()
        .children(list.map((row, i) => {
          if (row === null) return div().mx(7).my(4).h(1).flex_none().bg(t.border);
          if (typeof row === "string") return div().px(8).pt(2).pb(4).flex_none().text_size(11.5).text_color(t.dim).child(row);
          const n = live.indexOf(row);
          return h_flex()
            .id(`tm-${i}`)
            .h(31)
            .flex_none()
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .text_color(this.busy ? t.dim : t.foreground)
            .when(n === at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(row, cx))
            .child(svg(`mods/workspace-chrome/${row[1]}.svg`).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().child(row[0]))
            .when(row[0] === "Rename", (el) => el.child(div().text_size(11).text_color(t.dim).child(shortcut("tab.rename"))));
        })));
  }
}
