# Agent Activity Analyzer

A single-page, client-side tool for turning Zendesk's **"Agent updates" drill-in
exports** into activity and timing views for the support team — individual,
team, and stakeholder-facing. No backend, no accounts: everything runs in the
browser and persists to `localStorage` on your machine.

This is an **activity** tool, not a productivity/quality tool — it answers
*when and how much* agents are working (comment volume, solve volume, time of
day, day of week), not whether the work was fast or good (that's what the
Team Metrics Dashboard is for).

## Files

- `activity_index.html` — open this one in your browser
- `activity_styles.css` — Recurly-branded dark theme
- `activity_app.js` — all data parsing, analysis, and rendering logic
- `activity_README.md` — this file

Keep all four files in the same folder — the HTML file references the other
two by relative path.

## What to upload

Zendesk Explore → **Agent updates → Internal comments / Public comments /
Tickets commented / Tickets solved** drill-in exports, as CSV. Each file
needs these columns: *Update ticket ID, Update - Timestamp, Update ticket
group, Updater name*, plus the metric column itself. Drop all four (or just
one, or re-upload one later — they're additive) onto the upload zone, or
click to browse. File type is auto-detected from the header row; delimiter
(comma or semicolon) is also auto-detected.

**A single combined per-agent export also works.** If your "Agent updates"
drill-in includes every metric column together in one file (Updates,
Comments, Public comments, Internal comments, Tickets updated w/comment,
Tickets solved, Tickets created — one row per update event) instead of four
separate single-metric files, drop that in directly. It's auto-detected and
split into the same four internal buckets, so every chart, heatmap, and the
Shift Benchmark work identically either way.

One nuance either way: the "Tickets updated w/comment" column, at the
per-row grain this tool reads, is a per-*update* flag (does this update
carry a comment), not a distinct-ticket count — so it will typically be
noticeably higher than the same-named figure in an aggregate/summary
export, which usually counts distinct tickets. Both are correct; they're
just measuring at different grains.

Re-uploading a file you've already loaded won't create duplicates — rows are
de-duplicated by ticket + timestamp + agent + value.

## Timezone

Zendesk exports these timestamps in the account's local time, which for this
export is **US Central (CST)** — the timezone the Tier 1 support schedule
itself runs on. CST is treated as the baseline with no shift; switching the
timezone selector in the sidebar re-buckets every hour-of-day, day-of-week,
heatmap, and weekly chart into MST/PST/EST/IST/PHT/UTC instead, using fixed
offsets from CST (no daylight-saving adjustment).

## Views

**Individual** — pick an agent from the dropdown. Shows tickets solved,
total comments (internal + public), tickets touched, comments-per-solve, and
% public, plus:
- A day × hour **activity heatmap** — hover a cell to see the exact count
- Bar charts for activity by hour of day and by day of week
- A weekly trend line (solved vs. comments)
- An internal/public split donut

**Team Overview** — the same shape at team level: solved-by-agent and
internal/public-by-agent bar charts, a sortable leaderboard table (click any
column header to sort), a team weekly trend, and a team-wide activity
heatmap for capacity planning (e.g. "when is the team busiest").

**Stakeholder View** — a cleaner, presentation-ready summary: headline KPIs,
a weekly volume chart, an auto-generated **Highlights** panel (top performer,
busiest time window, week-over-week trend direction), and a simple named
leaderboard chart. Click **Presentation Mode** to hide the sidebar for
screen-sharing; click again to exit.

## Name matching & aliases

Built-in name recognition covers the current roster (Lucy Padilla, Sebastian
Sanchez, Jonathan Rondon, Mariana De Sousa, Santiago Yepes, Obed Tejada,
Andres Mejia, Mary Hernandez, Laura Posada) under their common Zendesk export
spellings. If a file uses a name variant that isn't recognized, it shows up
in an "unrecognized names" banner on the Upload page — click it to jump to
the alias manager, pick which agent it maps to, and it resolves immediately
across all data already loaded (no re-upload needed).

## Backup & reset

- **Export JSON backup** downloads everything (raw data + aliases) as one
  file — useful before clearing browser storage, or to hand off/restore on
  another machine.
- **Restore from backup** loads a previously exported file back in.
- **Reset all data** clears everything in this browser (uploads, aliases).
  This cannot be undone from within the tool — export a backup first if
  you're not sure.

## Known limitations

- "Avg / week" figures divide by however many distinct weeks appear in the
  uploaded data, including a partial current week if today falls mid-week —
  so it's a slight underestimate right after a fresh export.
- Timezone offsets are fixed (no DST); revisit `TZ_OFFSETS` in
  `activity_app.js` around DST transitions if precision matters.
- This reads *activity* (when/how much), not quality — pair with the Team
  Metrics Dashboard for FRT, CSAT, SLA, and reopen-rate context.
