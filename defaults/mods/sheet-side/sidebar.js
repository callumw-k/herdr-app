import { div } from "gpui-kit";
import { layout, layoutOptions, run, setShared, shared } from "herdr";

export const SIDEBAR = { id: "sidebar" };
export const SPACES = { id: "spaces" };
export const DEFAULT_SIDEBAR_WIDTH = 268;
export const RAIL_CELL = 36;
export const RAIL_ROW = 28;
export const railBadge = (t, color, size = 6) => div().absolute().right(-3).bottom(-2).size(size).rounded_full()
  .border_1().border_color(t.chrome).bg(color);
export const EXPANDED_MIN = 220;
export const RAIL_WIDTH = 44;
export const SNAP_AT = (RAIL_WIDTH + EXPANDED_MIN) / 2;
export const expanded = width => typeof width === "number" && width >= EXPANDED_MIN;
export const sidebarMode = () => layoutOptions().sidebar_button === "hide" ? "hide" : "rail";
export const sidebarWidthKey = (name = shared("layout")) => JSON.stringify(["sidebar.width", name]);
export const spacesSizeKey = (name = shared("layout")) => JSON.stringify(["spaces.size", name]);
export const resizeSidebar = px => run("layout.resize", { ...SIDEBAR, px });
// A hidden sidebar leaves the sheet at the window's edge, so a margin takes its place.
// Both changes go out together: one resize for the terminals, not two.
const MARGIN = { id: "sheet-left-margin" };
export const hideSidebar = () => { run("layout.hide", SIDEBAR); run("layout.show", MARGIN); };
export const showSidebar = () => { run("layout.show", SIDEBAR); run("layout.hide", MARGIN); };

export function rememberWidth(root, sidebar) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  const source = root?.cloned_from?.name;
  const inherited = [
    sidebar.size?.px,
    source ? shared(sidebarWidthKey(source)) : null,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

let railSpaces = null;
export const setRailSpaces = px => { railSpaces = px; };

export function restoreSpaces() {
  const key = spacesSizeKey();
  const saved = shared(key);
  if (!saved) return;
  run("layout.resize", { ...SPACES, ...(typeof saved.px === "number" ? { px: saved.px } : { weight: saved.weight ?? 1 }) });
  setShared(key, null);
}

export function fitSpaces(node, px) {
  const key = spacesSizeKey();
  if (!shared(key)) setShared(key, node.size ?? { weight: 1 });
  run("layout.resize", { ...SPACES, px });
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function toggleSidebar() {
  const root = layout();
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    resizeSidebar(expanded(width) ? width : expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH);
    restoreSpaces();
    if (sidebar.hidden) showSidebar();
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (sidebarMode() === "hide") return hideSidebar();
  resizeSidebar(RAIL_WIDTH);
  const spaces = findNode(root, SPACES.id);
  if (spaces && !spaces.hidden && railSpaces !== null) fitSpaces(spaces, Math.max(spaces.min ?? 0, railSpaces));
}
