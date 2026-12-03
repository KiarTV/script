# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Tauri v2 desktop window on Windows. The UI is web technology inside a native frame,
so it follows web rules, but it must feel like a desktop app, not a website.)

## Users

Kiar (solo developer and the only admin) plus a few approved friends. All are PC gamers
on Windows. The app mostly sits in the system tray while a game runs; people open it to
switch macros on or off, tweak one, or build a new one, then go back to the game.

## Product Purpose

A Windows macro app where seeing the screen is the core feature: find a picture on
screen, read text off the screen, then act (click, press keys, type, run another macro).
Plain hotkey macros (auto-click, hold a key) are the simple case. Success: a macro like
Kiar's fishing macro is built in the app without code and runs reliably in a real game
session.

## Positioning

A macro is a sentence you can read ("When F6 is on, find the bobber in the middle, then
click it"), built from steps that generate sandboxed Luau, and your macros live on a
picture of your real keyboard (G HUB-style assignments view for the G910).

## Operating Context

- Used beside a running game, often on the same monitor; quick in and out.
- Logitech G910 keyboard; G HUB is used daily, so its assignments view is a familiar
  reference for layout and density (not its colours or branding).
- Macros sync across the user's PCs; the admin sends macros to friends' Inbox; friends
  must accept each version (consent, permissions, diff, ban warning).
- Kiar's main PC runs AtlasOS (stripped Windows); some OS features may be missing.

## Capabilities and Constraints

- Screens today: Macros (list + keyboard map), full-screen macro editor (Steps | Code),
  Account (email-code sign-in, PCs), Send/Admin (send macros, approve people, sharing
  mode). Phase 5 adds Settings (G HUB import, G-key setup) and first-run onboarding
  (panic key, ban warning). Inbox (Phase 4 consent flow) is planned.
- Panic key `Pause` always stops everything; the UI must make it obvious.
- Macros run sandboxed; shared macros never run without explicit consent.
- No telemetry. Light theme decision is reopened by the 2026-12-03 redesign.
- Minimum window 720×520.
- Undecided: final app name (working name "Macro tool").

## Brand Commitments

- No Logitech branding. G HUB is a layout reference only.
- Plain, direct voice: sentence case, state said in words ("On · F6", "waiting for
  approval"), errors say what happened and how to fix it.

## Evidence on Hand

Real macros from Kiar's use (Auto-fish, auto-click). No users, testimonials or metrics
exist; never invent them.

## Product Principles

1. The macro reads as a sentence; anything that hides that sentence is worse.
2. Stopping is always one key away and always visible.
3. Everyday actions on everyday screens; one-off setup lives in Settings.
4. Nothing from someone else runs without the user saying yes to that exact version.
5. Quick in, quick out: the user is mid-game.

## Accessibility & Inclusion

Controls at least 44px tall, visible keyboard focus everywhere, state never by colour
alone, `prefers-reduced-motion` respected.
