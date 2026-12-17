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
## Iteration 7 (Dec 2026) – Self-hosting preparation (no functional changes)
- Removed emergentintegrations + unused python deps; removed preinstall cmd-guard hook
- CORS via CORS_ORIGINS env (off when empty); secrets-based household codes; global 500 handler + LOG_LEVEL
- Android/iOS ID -> com.tickell.fasttrackbudget
- Added docker-compose.yml (mongo 7 w/ auth + app user, backend, nginx web), Dockerfiles, nginx.conf (rate limits, same-origin /api), .env.example
- deploy/: backup.sh (14-day retention, keep 14 newest), restore.sh, update.sh, systemd nightly timer, mongo-init user script
- SELF_HOSTING.md: Linux Mint 22.3 + Tailscale Serve guide, backups/restore, updates, APK build (EAS or local Gradle), DB reference

## Iteration 8 (Dec 2026) – packaging fix
- .gitignore: !.env.example so the template reaches GitHub; compose validated (mongo-data + mongo-config declared)
- frontend/Dockerfile: works with or without yarn.lock

## Iteration 9 (Dec 2026)
- Emergent auto-commit never includes .env* or yarn.lock -> added deploy/ftb-settings.example and frontend/yarn-lockfile.txt; Dockerfile + docs updated

## Iteration 10 (Dec 2026)
- Household name (create, show on dashboard, rename in Edit)
- Past weeks without a saved budget snapshot show $0 budget (week view + history)
