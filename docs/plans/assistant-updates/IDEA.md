---
slug: assistant-updates
status: confirmed
mode: thorough
created: 2026-12-04
---

# Automatic updates from the personal assistant

## What we're building

The personal assistant chat shows an update when a thread is ready for Collin, stalls, or needs him, across all projects. When Collin asks about a project with an available project lead, the assistant checks with that lead first. It can still read threads across projects for details.

## Why — the problem

Collin has to ask the assistant or check the thread list to find out what changed. When he asks about a project, the assistant can read its threads but cannot ask the project lead for context.

## What good looks like

- Collin can open the assistant chat and see what changed, which thread it concerns, and what needs his attention.
- The same event produces one notice, including when a machine reconnects and resends it.
- When a project lead is available, Collin gets an answer informed by that lead. If the lead is unavailable, the assistant can still answer from the threads it can read.

## Not doing

The **Pull request merge notices** follow-up covers a separate update when a pull request merges. The **Package completion notices** follow-up covers when a whole package is finished. This plan covers updates from member threads and requests from the package coordinator. The **Waiting lead startup recovery** follow-up covers more specific sign-in instructions and changes to automatic retries. The existing personal assistant UI and action fixes are covered by their own follow-up. Updates to other communication channels are outside this plan.

## Constraints

The personal assistant stays opt-in. The assistant's existing access to threads across projects and machines remains available.
