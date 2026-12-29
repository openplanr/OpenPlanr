---
id: "SPEC-900"
title: "Export a list"
slug: "version-unsupported"
schemaVersion: "1.3.0"
status: "shaped"
priority: "P2"
created: "2026-12-28"
updated: "2026-12-28"
ui_files: []
tech_dependencies: []
---

# SPEC-900: Export a list

## Context & Goal

Readers keep a list of saved articles and want to take it with them.

## Audience

**Primary:** Readers with saved articles.

## Outcome & Measurement

**Statement:** A reader can export the whole list without help.

## Functional Requirements

- The export contains every saved article once.

## Business Rules

- Only the owner of a list can export it.

## Constraints

- No new runtime dependency.

## Evidence Expectations

- An integration test exports a list and reads it back.

## Failure Modes

- The export is interrupted; the reader can start it again.

## Rollback

Hide the export action. Saved lists do not change.

## Scope Boundaries

### In Scope

- Exporting one list.

### Out of Scope

- Importing a list.

## Acceptance Criteria

- **AC-001:** Given a list with articles, when it is exported, then the file contains each article once.
- **AC-002:** Given an empty list, when it is exported, then the file says that the list is empty.

## Declared Risk Specialists

- None.

## Notes for Decomposition

- One task is enough.
