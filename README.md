# Nexus Tracker — AMTechNexus

A shared lead + payment tracker for the AMTechNexus team, built as a single-page
app with live sync and built-in reminders.

## Use it now (live, shared version)

**https://claude.ai/code/artifact/d9ec7a78-9bc3-4009-883d-af44cae5841a**

Open this link — that's the real, working tracker. It runs as a Claude
Artifact, which gives it a live shared database for free: whenever anyone
adds, edits, or deletes a lead or payment, every other open tab updates
automatically, no refresh needed.

- **Sharing:** the artifact starts private to whoever created it. Open it,
  use the page's own **Share** menu to share it with your teammate, and make
  sure both of you sign in to Claude under the *same organization/workspace*
  — the shared data store requires that.
- Anyone with edit access who opens the link sees and edits the same board.

## What it does

- **Leads** — business name, contact name, phone, email, notes, status
  (New → Contacted → Follow-up → Won/Lost), an owner field, and a next
  follow-up date/time.
- **Payments** — client name, amount + currency, monthly/yearly/one-time
  frequency, next due date, status, notes, and an owner field. "Mark paid"
  automatically rolls the due date forward by a month or a year.
- **Reminders** — a "Due soon" rail at the top surfaces anything overdue or
  due within 24 hours across both leads and payments. Every item also shows
  a live countdown chip ("Due in 45m", "Overdue 2d", ...).
- **Live sync** — both team members see the same data update in real time.

### How the "remind us 1 day and 1 hour before" part works

The app checks every item's date on a 30-second timer and, once per item per
threshold, will:
1. Update the browser tab's title with a `(N)` badge whenever something is
   due within 24 hours — visible even if the tab isn't focused.
2. Fire a native browser notification when a teammate has clicked **Enable
   reminders** and granted permission, at the 1-day mark and again at the
   1-hour mark.

This only fires while the tracker is open in a browser tab (there is no
backend/phone-push server behind it — see Limitations). Keeping it pinned
open in a tab during work hours is the intended way to use it.

## Limitations, honestly

- Browser push notifications require the tab to be open and permission
  granted; some in-app/embedded browser contexts restrict the Notification
  API entirely, in which case the "Due soon" rail and the tab-title badge
  are the fallback — both work without any permission.
- There's no email/SMS reminder channel. If you want that later, it needs a
  real backend (e.g. a scheduled job with an email/SMS provider) — happy to
  wire that up if you tell me which service you'd want to use.
- The shared live database is scoped to the artifact and to your Claude
  organization — it isn't reachable from outside claude.ai (see below for
  why this file also lives in GitHub).

## About the copy in this repository

`index.html` in this repo is the same app's source, kept here for version
history and backup. If you open it as a plain static file (e.g. via GitHub
Pages), it still renders and works as a local tool, but **without live
sync** — the real-time shared database is a capability the Claude Artifact
viewer grants at claude.ai, not something a plain static host can provide.
For the live, shared, two-person version, use the artifact link above.
