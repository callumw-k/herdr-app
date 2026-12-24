# Sidebar tab list hierarchy

Status: approved in conversation, 24 December 2026.

## Intent

In the Tabs list grouped by space, a space should read as the parent of its tabs, and a helper as the child of its agent. The machine name should stop crowding tab titles.

## Design

All of it lives in `defaults/mods/sheet-side/agents.js`.

- Grouped by space, group headers use `foreground`, semibold, 12.5px. Status headers in the priority view keep their status colours, weight and 11.5px size.
- Every group after the first has 12px above it. The first keeps 4px.
- When every row in a space's group is on the same other machine, the header shows its name at the right and the agent rows leave it out. Mixed groups, Pinned and the priority view keep it on each row.
- Helper labels are 12px, `muted` unless selected.
- Tab title colours, the selected row's background and the rail stay as they are.

## Approaches

- Weight, spacing and one machine name per group (picked): clear levels, and titles gain width.
- Indenting tabs under their space: costs about 22px on every row in a sidebar that already truncates.
- Brightening the headers alone: the smallest diff, but leaves the crowded rows and flat helpers.

## Plan

1. Unit test `groupMachine(members, tabs)`: one machine, mixed machines, a local tab beside a remote agent, all local, tabs only. Then add it to `agents.js`.
2. Render test that a remote group names its machine once in the grouped view and on the row in the priority view. Then apply the styles above.
3. Update the sidebar paragraph in `defaults/AGENTS.md`, then run the script and Rust tests.
