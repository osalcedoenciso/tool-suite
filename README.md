# Support Team Suite

One home for the Tier 1 Support team's tools: team metrics, agent activity, status timeline, 1:1 notes, team trends, and insights, all in one page with a sidebar and a light/dark toggle.

## 🚀 How to open it

This suite works with team data, so it is **not published as a public website**. To use it:

1. Click the green **Code** button above, then **Download ZIP**
2. Unzip the folder
3. Double-click **`index.html`** and it opens in your browser

Keep the whole folder together. Don't move `tools/` away from `index.html`.

## What's inside

| Tool | Folder | What it does |
|---|---|---|
| Team Metrics | [`tools/team-metrics`](tools/team-metrics) | Weekly team metrics dashboard |
| Agent Activity | [`tools/agent-activity`](tools/agent-activity) | When and how much agents work, with a Shift Benchmark tab |
| Status Timeline | [`tools/status-timeline`](tools/status-timeline) | Agent status timeline dashboard |
| 1:1 Notes | [`tools/one-on-one`](tools/one-on-one) | 1:1 meeting template |
| Team Trends | [`tools/team-trends`](tools/team-trends) | Leaderboard and daily trends |
| Insights | [`tools/insights`](tools/insights) | Findings drawn from the other tools' JSON backups |

Everything runs in your browser, and your data stays on your computer.

---

## Team targets

- CSAT: above **95%**
- Adherence: above **90%**
- Also tracked: QA, tickets assigned, tickets closed, tickets reopened, and SLA breaches

All data comes from Zendesk Explore exports. Today the suite shows CSAT, reopens, SLA, and solved tickets. QA, adherence, and tickets assigned are not built in yet.

## Technical details

One entry point wrapping all six tools — no rewrite, no shared
global state, so nothing that already works risks breaking.

## Open it

Open `index.html`. Everything else is relative paths, so keep the whole
folder together (don't move `tools/` separately from `index.html`).

## How it's built

`index.html` + `styles.css` + `app.js` are a thin **shell**: a sidebar and a
set of pages. The tools are untouched copies living in their own
folders under `tools/`, each loaded in its own `<iframe>` the first time you
click into it (lazy-loaded, so opening the shell doesn't load them all at
once). Because each iframe is its own document, `DS`, `STORE`, `LS_KEY`, etc.
never collide with each other or with the shell.

```
support_team_suite/
├── index.html          shell shape (sidebar + pages)
├── styles.css           shell styling (same brand tokens as the tools)
├── app.js                shell nav + theme + iframe lazy-load + agent picker
└── tools/
    ├── team-metrics/     Team Metrics Dashboard
    ├── agent-activity/    Agent Activity Analyzer (+ Shift Benchmark tab)
    ├── status-timeline/    Status Timeline Dashboard
    ├── one-on-one/          1:1 Meeting Template
    └── team-trends/          Team Trends Dashboard (leaderboard + daily trend)
    └── insights/              Team Insights (cross-tool findings from JSON backups)
```

## Sidebar structure

- **Home** — tiles for the 3 lenses and the tools.
- **Individual / Group / Stakeholder** — "lens" pages. Right now these are
  link lists: pick an agent (Individual only) and click through to the
  relevant tool. They don't yet deep-link to that agent's specific tab
  inside the target tool.
- **Team Metrics / Agent Activity / Status Timeline / 1:1 Notes** — direct
  access to each tool, full-height iframe, plus an "Open in new tab" link.

## Light / dark mode

A toggle switch at the bottom of the sidebar controls the tools at
once — flipping it broadcasts the choice to every open tool iframe (and to
any tool opened later in the session) via `postMessage`. Each tool also
remembers the last theme it was told to use in its own `localStorage`, so
opening a tool standalone (outside the shell) keeps whatever it saw last.

Three of the four tools (Team Metrics, Agent Activity, Status Timeline)
are dark-first, so light mode there is a genuinely new palette. The 1:1
Meeting Template is the opposite — its default look already *is* the light
"paper" theme, with an intentionally dark "ink" sidebar as part of its
identity; the toggle there adds a dark "night" variant for the paper/main
area only, and leaves the ink sidebar dark in both modes on purpose.

## Insights

The 6th tool, **Insights**, reads the JSON backups exported from the other
tools and produces rule-based (not AI-generated) call-outs, per-agent
badges, and concern flags — see `tools/insights/index.html`'s own README
for the full breakdown. This also required adding JSON export/persistence
to Team Metrics Dashboard, which previously had none (session-only).

## Known limitation — no deep-linking yet

Clicking an Individual-view link opens the right *tool*, but you still pick
the same agent again inside that tool's own dropdown. Two ways to close
this gap later:

1. **Add URL param support to each tool**: a few lines reading
   `?agent=lucy&tab=individual` from `location.search` and pre-selecting it
   on load. Low risk, additive.
2. **Shared aggregation view**: a new shell page reading each tool's
   exported JSON backup and rendering a combined per-agent summary without
   opening each tool at all. Bigger lift.

## Adding a stakeholder view to Team Metrics

Only the Agent Activity Analyzer has a dedicated "Stakeholder View" tab
today. If you want the same for Team Metrics, that's a scoped addition —
say the word.
