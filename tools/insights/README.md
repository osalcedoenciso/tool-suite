# Team Insights

Cross-tool findings for the whole Support Team Suite — reads the JSON
backups exported from the other 4 tools and produces rule-based (not
AI-generated) call-outs, per-agent badges, and concern flags.

## Files

- `index.html` — open this in your browser
- `insights_app.js` — parsing, ported shift logic, and all page rendering
- `insights_styles.css` — styling

## What to upload

Drop the **JSON backup** from each tool's sidebar ("Export JSON backup" /
"Export backup (.json)"):

- Team Metrics Dashboard
- Agent Activity Analyzer
- Status Timeline Dashboard
- Team Trends Dashboard

Any combination works — pages simply show an empty state until their
source is uploaded. File type is auto-detected from the JSON shape; drop
all four at once or one at a time.

## Pages

- **Agent Badges** — qualitative tags per agent (Strong/Watch: Quality,
  Activity, Attendance, Trending up/down), not a single composite score.
  See the domain pages below for the actual numbers behind each badge.
- **Quality & SLA** — from Team Metrics: SLA rate, CSAT, reopen rate vs.
  team average, best/needs-attention call-outs.
- **Activity Volume** — from Agent Activity Analyzer: solved/comments
  totals and per-agent trend direction (only this source has real
  per-event timestamps, so it's the only one that can show individual
  trend direction, not just team-wide).
- **Attendance** — from Status Timeline: Online % of tracked time, with
  out-of-shift Offline already excluded exactly like the Status Timeline
  tool itself does; flagged out-of-shift entries.
- **Team Trends** — from Team Trends: the agent leaderboard, plus
  team-wide (not per-agent) growth/decline direction on comments, tickets
  commented, solved, and created.
- **Concerns & Gaps** — every threshold crossed across all four sources,
  in one flat list.

## How the numbers are computed

Nothing here is a live read of your data by a model — it's fixed rules:
team-average comparisons, fixed thresholds (SLA < 90%, CSAT < 85%, reopen
rate > 1.4x team average, Online % < 80%, etc.), and first-half-vs-second-
half trend comparisons. That means the same backups always produce the
same findings, and you can trace any call-out back to the specific number
behind it on that domain's page.

## Name matching across tools

Each tool spells names differently (`Mariana De Sousa` vs. `Mariana D` vs.
`mariana`) — Insights maps all known variants for the core 9 agents to one
canonical identity so a single agent's data lines up correctly across all
four sources. Agents outside the core 9 (tracked only in Status Timeline
or Team Trends) still get a consistent identity across those two tools,
just with no Quality/Activity Volume data.

## Kamalendu G

Excluded from badges, leaderboards, and concern flags — not tracked, per
the same team decision already applied in Status Timeline and Team Trends.

## Known limitations

- **Per-agent trend direction only exists for Activity Volume.** Team
  Trends' daily exports are team-wide only (no per-agent date breakdown),
  so its "growing/decreasing" call-out is for the whole team, not
  individual agents.
- **The Activity Analyzer's "Tickets Commented" figure counts every
  update row**, not just ones where a comment was actually added — this
  matches a quirk in that tool's own calculation, kept here on purpose so
  Insights doesn't disagree with what Activity Analyzer itself shows.
- This is a snapshot at upload time — re-upload fresher backups from each
  tool to update the findings.
