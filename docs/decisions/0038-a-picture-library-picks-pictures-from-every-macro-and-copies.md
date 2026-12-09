# 0038: A picture library picks pictures from every macro and copies them in

Date: 2026-12-09 · Status: accepted

## Context

Pictures live per macro (`assets/<macro id>/<name>.png` plus the window size they were
captured at). Reusing one meant capturing or uploading it again. Kiar asked to pick from
pictures that are already there, and to rename them and delete unused ones.

## Decision

A "Picture library" dialog on picture steps shows every macro's pictures, this macro first.
Picking one from another macro copies it (with its window size) into this macro under a free
name (`name-2.png`); macros stay self-contained, so sharing, sync and the clipboard (ADR 0032)
are unchanged. Rename works on any macro's picture: `rename_picture` renames the file, the
list, picture steps and code that quotes the name; the open draft comes back renamed by the
same Rust code. Delete is offered only when no step or code uses the picture (checked on the
draft in the UI and on the saved macro in the backend).

## Consequences

A picture used by several macros is stored once per macro, and editing one copy doesn't
change the others. A shared, app-wide library would need storage, sharing and sync changes.
