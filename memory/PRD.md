# Weekly Spend Tracker – PRD
## Problem
Simple weekly spend tracker for 2 people, synced. Weekly Budget = sum of category budgets. Spends allocated to categories, subtracted from budget. Dashboard colour coded per category: green <75%, orange 75–99%, red >=100%. No-frills, low cost.
## Choices
Used as a web page on the phone (Expo web; it also runs in Expo Go/Android), shared 6-char household code (no login), week starts Monday, fresh each week, $.
## Implemented (Dec 2026)
- FastAPI + MongoDB: households, categories (CRUD, budget), spends (add/delete, by date), week view endpoint
- Screens: join/create household, dashboard (week nav, totals, coloured categories, spend list), add spend, categories & budget editor (shows household code, leave)
- Auto refresh every 15s + pull-to-refresh for sync
## Backlog
- P1: weekly history summary; edit an existing spend
- P2: who-entered-it tag; export CSV
## Iteration 2 (Dec 2026)
- Edit spends (tap a row), "Entered by" name tag (remembered per phone), History screen (12 past weeks, left over vs current budget), Share summary (share sheet / SMS fallback)
## Iteration 3 (Dec 2026)
- App icon (green/orange/red bars + arrow), splash/adaptive bg #111827
- Weekly budget snapshots (week_budgets collection) so past weeks/history keep their budgets
- Monday banner: last week's leftover + amount to transfer, dismissible per week
