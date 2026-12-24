import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

async function load(mod: string, file: string, name: string, bindings = {}) {
  const url = new URL("../defaults/mods/" + mod + "/" + file, import.meta.url);
  const source = (await readFile(url, "utf8")).replace(/^import .*;\n/gm, "").replace(/^export (default )?/gm, "");
  return new Function(...Object.keys(bindings), source + "\nreturn " + name)(...Object.values(bindings));
}

async function harness() {
  const data = new Map<string, string>();
  const tasks: Promise<void>[] = [];
  const labels: string[][] = [];
  const actions: unknown[] = [];
  const after = new Map<number, ((context: unknown) => void)[]>();
  const delay = Promise.withResolvers<void>();
  const globals = {
    View: class {}, checking: () => false, props: () => null, ScrollHandle: { new: () => ({}) },
    localStorage: {
      getItem: (key: string) => data.get(key),
      setItem: (key: string, value: string) => data.set(key, value),
    },
    run: (...args: unknown[]) => actions.push(args),
    hc: async (args: string[]) => { labels.push(args); await delay.promise; return { code: 0 }; },
  };
  const cx = {
    notify() {},
    spawn(fn: (context: unknown) => Promise<void>) { tasks.push(fn(cx)); },
    timer: {
      every() {},
      after(ms: number, fn: (context: unknown) => void) { after.set(ms, [...(after.get(ms) ?? []), fn]); },
    },
  };
  const AgentList = await load("sheet-side", "agents.js", "AgentList", globals);
  const Tabs = await load("sheet-tabs", "main.js", "Tabs", globals);
  return {
    data, labels, actions, cx, release: delay.resolve,
    agents: () => new AgentList(cx, true),
    tabs() { const view = new Tabs(); view.init(); return view; },
    expire(ms: number) { const callbacks = after.get(ms) ?? []; after.delete(ms); for (const call of callbacks) call(cx); },
    async settled() { await Promise.all(tasks.splice(0)); },
  };
}

test("the sidebar formats shortcut chords and secondary modifiers like the key guide", async () => {
  const formatShortcut = await load("sheet-side", "menus.js", "formatShortcut");
  const chord = "secondary-shift-PageDown ctrl--";
  expect(formatShortcut(chord, false)).toBe("Ctrl ⇧ Page Down, Ctrl -");
  expect(formatShortcut(chord, true)).toBe("⇧⌘Page Down, ⌃-");
});

test("the first space uses layout clicks over a previously saved panel", async () => {
  const h = await harness();
  h.data.set("panels", '{"s1":"files","s2":"changes"}');
  h.tabs().syncPanel({ id: "s1" }, { hidden: true }, {}, ["files", "changes"], h.cx);
  expect(h.actions).toEqual([]);
  expect(JSON.parse(h.data.get("panels")!)).toEqual({ s1: null, s2: "changes" });
});

test("a reset that interrupts panel restoration records the final closed state", async () => {
  const h = await harness();
  h.data.set("panels", '{"s2":"files"}');
  const tabs = h.tabs();
  tabs.syncPanel({ id: "s1" }, { hidden: true }, {}, ["files"], h.cx);
  tabs.syncPanel({ id: "s2" }, { hidden: true }, {}, ["files"], h.cx);
  expect(h.actions.at(-1)).toEqual(["layout.show", { id: "panel" }]);
  tabs.syncPanel({ id: "s2" }, { hidden: true }, {}, ["files"], h.cx);
  h.expire(1000);
  tabs.syncPanel({ id: "s2" }, { hidden: true }, {}, ["files"], h.cx);
  expect(JSON.parse(h.data.get("panels")!)).toEqual({ s1: null, s2: null });
});

test("closing a panel that is unavailable in this layout preserves its saved choice", async () => {
  const h = await harness();
  h.data.set("panels", '{"s2":"prs"}');
  const tabs = h.tabs();
  tabs.syncPanel({ id: "s1" }, { hidden: false }, { active: "files" }, ["files"], h.cx);
  tabs.syncPanel({ id: "s2" }, { hidden: false }, { active: "files" }, ["files"], h.cx);
  expect(h.actions).toEqual([["layout.hide", { id: "panel" }]]);
  tabs.syncPanel({ id: "s2" }, { hidden: true }, {}, ["files"], h.cx);
  expect(JSON.parse(h.data.get("panels")!)).toEqual({ s1: "files", s2: "prs" });
});

test("expiring optimistic feedback cannot drop an unpin queued behind a slow pin", async () => {
  const h = await harness();
  const list = h.agents();
  const agent = { address: "cloud/t1", pinned: false };
  list.togglePin(agent, h.cx);
  list.togglePin(agent, h.cx);
  h.expire(4000);
  expect(h.labels).toEqual([["label", "cloud/t1", "herdr.pinned=1"]]);
  h.release();
  await h.settled();
  expect(h.labels).toEqual([["label", "cloud/t1", "herdr.pinned=1"], ["label", "cloud/t1", "herdr.pinned="]]);
});

test("a click after feedback expires follows the pin state shown by the row", async () => {
  const h = await harness();
  const list = h.agents();
  const agent = { address: "cloud/t1", pinned: true };
  list.togglePin(agent, h.cx);
  h.expire(4000);
  list.togglePin(agent, h.cx);
  h.release();
  await h.settled();
  expect(h.labels).toEqual([["label", "cloud/t1", "herdr.pinned="], ["label", "cloud/t1", "herdr.pinned="]]);
});

test("the rail fits the spaces block once, and unfolding restores the split it had", async () => {
  const store = new Map<string, unknown>();
  const runs: unknown[][] = [];
  let spaces: any = { id: "spaces", min: 90, size: { px: 200 } };
  const herdr = {
    layout: () => ({ id: "root", children: [spaces] }), layoutOptions: () => ({}),
    shared: (key: string) => key === "layout" ? "main" : store.get(key), setShared: (key: string, value: unknown) => store.set(key, value),
    run: (...args: unknown[]) => runs.push(args),
  };
  const sidebar = await load("sheet-side", "sidebar.js", "({ SPACES, findNode, fitSpaces, restoreSpaces, setRailSpaces })", herdr);
  const SheetSide = await load("sheet-side", "main.js", "SheetSide", { View: class {}, checking: () => false, ...herdr, ...sidebar });
  const view = new SheetSide();
  view.spaces = { railHeight: 6 * 28 };

  view.fitSpaces(true);
  expect(store.get('["spaces.size","main"]')).toEqual({ px: 200 });
  expect(runs).toEqual([["layout.resize", { id: "spaces", px: 35 + 168 }]]);
  spaces = { ...spaces, size: { px: 210 } };
  view.fitSpaces(true);
  expect(runs).toHaveLength(1);
  expect(store.get('["spaces.size","main"]')).toEqual({ px: 200 });

  view.fitSpaces(false);
  expect(runs.at(-1)).toEqual(["layout.resize", { id: "spaces", px: 200 }]);
  expect(store.get('["spaces.size","main"]')).toBeNull();
  view.fitSpaces(false);
  expect(runs).toHaveLength(2);

  view.spaces.railHeight = 28;
  spaces = { ...spaces, size: { weight: 1 } };
  view.fitSpaces(true);
  expect(runs.at(-1)).toEqual(["layout.resize", { id: "spaces", px: 90 }]);
  view.fitSpaces(false);
  expect(runs.at(-1)).toEqual(["layout.resize", { id: "spaces", weight: 1 }]);
});

test("a sidebar dragged narrow snaps to the rail or the narrowest open width, whichever is nearer", async () => {
  const runs: unknown[][] = [];
  const SheetSide = await load("sheet-side", "main.js", "SheetSide", {
    View: class {}, checking: () => false, RAIL_WIDTH: 44, EXPANDED_MIN: 220, SNAP_AT: 132,
    expanded: (px: number) => px >= 220, resizeSidebar: (px: number) => runs.push([px]),
  });
  const view = new SheetSide();
  for (const px of [76, 131]) view.snapRail({ size: { px } });
  for (const px of [132, 219]) view.snapRail({ size: { px } });
  for (const node of [{ size: { px: 44 } }, { size: { px: 220 } }, { size: { px: 300 } }, { hidden: true, size: { px: 76 } }, null])
    view.snapRail(node);
  expect(runs).toEqual([[44], [44], [220], [220]]);
});

test("folding and unfolding send the sidebar and spaces resizes in one go", async () => {
  const store = new Map<string, unknown>([["sidebar.width", 268]]);
  const runs: unknown[][] = [];
  let sidebar: any = { id: "sidebar", size: { px: 268 }, children: [{ id: "spaces", min: 90, size: { px: 200 } }] };
  const side = await load("sheet-side", "sidebar.js", "({ toggleSidebar, setRailSpaces })", {
    layout: () => ({ id: "root", children: [sidebar] }), layoutOptions: () => ({}),
    shared: (key: string) => key === "layout" ? "main" : store.get(key), setShared: (key: string, value: unknown) => store.set(key, value),
    run: (...args: unknown[]) => runs.push(args),
  });
  side.setRailSpaces(147);
  side.toggleSidebar();
  expect(runs).toEqual([["layout.resize", { id: "sidebar", px: 44 }], ["layout.resize", { id: "spaces", px: 147 }]]);

  runs.length = 0;
  sidebar = { ...sidebar, size: { px: 44 }, children: [{ id: "spaces", min: 90, size: { px: 147 } }] };
  side.toggleSidebar();
  expect(runs).toEqual([["layout.resize", { id: "sidebar", px: 268 }], ["layout.resize", { id: "spaces", px: 200 }]]);
});

test("the tab list adds tabs without an agent and never repeats a helper's tab", async () => {
  const plainTabs = await load("sheet-side", "agents.js", "plainTabs");
  const tab = (id: string, name = "1", named = false) => ({ id, name, named });
  const spaces = [
    { id: "s1", name: "app", tabs: [tab("agent"), tab("helper"), tab("shell"), tab("logs", "logs", true)] },
    { id: "s2", name: "~", tabs: [tab("home")] },
  ];
  const fish = { name: "fish" };
  const panes = [
    { tab: "agent", terminal: "t1" }, { tab: "agent", terminal: "t2", program: fish },
    { tab: "helper", terminal: "t3" },
    { tab: "shell", terminal: "t4", program: fish, cwd: "/code/app/" },
    { tab: "logs", terminal: "t5", program: fish, cwd: "/var/log" },
    { tab: "home", terminal: "t6", program: fish, cwd: "/code/docs" },
    { tab: "home", terminal: "t7", program: { name: "Neovim" }, cwd: "/code/docs", focused: true },
  ];
  const rows = plainTabs(spaces, panes, [{ address: "t1", tab: "agent" }], new Set(["t3"]));
  expect(rows.map((r: any) => [r.space.id, r.tab.id, r.label, r.folder])).toEqual([
    ["s1", "shell", "fish", null], ["s1", "logs", "logs", "log"], ["s2", "home", "Neovim", "docs"],
  ]);
});

test("the tab list marks where you are even when the shell beside an agent has focus", async () => {
  const currentRow = await load("sheet-side", "agents.js", "currentRow");
  const agents = [{ address: "t1", tab: "a" }, { address: "t2", tab: "a" }];
  const nested = new Set(["t9"]);
  const panes = [{ tab: "a", terminal: "t3" }, { tab: "h", terminal: "t9" }, { tab: "h", terminal: "t10" }];
  expect(currentRow({ tab: "a", terminal: "t2", agent: "t2" }, "a", agents, nested, panes)).toBe("t2");
  expect(currentRow({ tab: "a", terminal: "t3", agent: null }, "a", agents, nested, panes)).toBe("t1");
  expect(currentRow({ tab: "h", terminal: "t10", agent: null }, "h", agents, nested, panes)).toBe("t9");
  expect(currentRow({ tab: "s", terminal: "t4", agent: null }, "s", agents, nested, panes)).toBeNull();
  expect(currentRow(null, "a", agents, nested, panes)).toBe("t1");
});

test("an agent named only as the fallback, from another tab, is not where you are", async () => {
  const currentRow = await load("sheet-side", "agents.js", "currentRow");
  const agents = [{ address: "t1", tab: "a" }, { address: "t5", tab: "b" }];
  const nested = new Set(["t8", "t9"]);
  const panes = [{ tab: "a", terminal: "t3" }, { tab: "h", terminal: "t9" }, { tab: "s", terminal: "t4" }];
  expect(currentRow({ tab: "s", terminal: "t4", agent: "t1" }, "s", agents, nested, panes)).toBeNull();
  expect(currentRow({ tab: "s", terminal: "t4", agent: "t9" }, "s", agents, nested, panes)).toBeNull();
  expect(currentRow({ tab: "a", terminal: "t3", agent: "t5" }, "a", agents, nested, panes)).toBe("t1");
  expect(currentRow({ tab: "s", terminal: "t4", agent: "t8" }, "s", agents, nested, panes)).toBe("t8");
});

test("a space's header names a machine only when every row in it is on that machine", async () => {
  const groupMachine = await load("sheet-side", "agents.js", "groupMachine");
  const agent = (address: string) => ({ agent: { address } });
  const tab = (machine: string | null) => ({ space: { machine } });
  expect(groupMachine([agent("vm/t1"), agent("vm/t2")], [tab("vm")])).toBe("vm");
  expect(groupMachine([], [tab("vm")])).toBe("vm");
  expect(groupMachine([agent("vm/t1"), agent("mac/t2")], [])).toBeNull();
  expect(groupMachine([agent("vm/t1")], [tab(null)])).toBeNull();
  expect(groupMachine([agent("t1"), agent("t2")], [tab(null)])).toBeNull();
});
