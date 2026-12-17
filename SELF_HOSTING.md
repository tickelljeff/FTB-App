# FTB (Fast Track Budget) – Self-Hosting Guide for Linux Mint 22.3

This guide runs FTB entirely on your own Linux PC with Docker. You don't need an Emergent account, key or service.
Phones connect privately over **Tailscale** and use FTB in the browser (an Android APK can be built later, see section 12).

---

## 1. What runs where

```
Phone (browser, Tailscale app on)
   │  https://<pc-name>.<tailnet>.ts.net   (private HTTPS, only your tailnet)
   ▼
Tailscale Serve on the PC  ──►  127.0.0.1:8080
                                   │
                         ┌─────────┴──────────┐  Docker (project "ftb")
                         │ web     nginx: app files + /api forwarder + rate limits
                         │ backend FastAPI (uvicorn, 2 workers)
                         │ mongo   MongoDB 7 with authentication
                         └─────────┬──────────┘
                     Docker volume "ftb_mongo-data"  (database, survives rebuilds)
                     Host folder  BACKUP_DIR          (nightly backups, outside Docker)
```

| Item | Value |
|---|---|
| Android application ID | `com.tickell.fasttrackbudget` (iOS bundle ID is the same) |
| App name | Fast Track Budget |
| Database | MongoDB 7, database name from `DB_NAME` (default `ftb`) |
| Web port on the PC | `127.0.0.1:8080` (only reachable on the PC; Tailscale publishes it privately) |
| Database port | none, so MongoDB can't be reached from outside Docker |

### Repository files used for self-hosting

```
docker-compose.yml                     all services, volumes, restart policy, log rotation
deploy/ftb-settings.example            settings template – copy to .env and fill in
                                       (same content as .env.example; Emergent's GitHub sync skips files named .env*)
frontend/yarn-lockfile.txt             committed copy of yarn.lock (Emergent's sync skips yarn.lock); used by frontend/Dockerfile
                                       after changing packages run: cp frontend/yarn.lock frontend/yarn-lockfile.txt
backend/Dockerfile                     FastAPI production image
backend/requirements.txt               minimal Python dependencies
frontend/Dockerfile                    builds the Expo web app, serves it with nginx
frontend/nginx.conf                    web server, /api forwarding, rate limits
deploy/mongo-init/01-create-app-user.js  creates the app's database user on first start
deploy/backup.sh                       backup + retention
deploy/restore.sh                      restore a backup
deploy/update.sh                       backup → git pull → rebuild → restart
deploy/systemd/ftb-backup.service      nightly backup job
deploy/systemd/ftb-backup.timer        runs it nightly at 02:30
SELF_HOSTING.md                        this guide
```

---

## 2. Install Docker, Git and Tailscale (one time)

Linux Mint 22.3 is based on Ubuntu 24.04 ("noble"). Open a Terminal and run:

```bash
# Git and basic tools
sudo apt update
sudo apt install -y git ca-certificates curl openssl

# Docker Engine + Compose plugin (official Docker repository)
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$UBUNTU_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Let your user run docker without sudo, and start Docker at boot
sudo usermod -aG docker $USER
sudo systemctl enable --now docker
```

**Log out and log back in** (or reboot) so the docker group applies. Check:

```bash
docker run --rm hello-world
docker compose version
```

Tailscale:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up          # opens a login link – sign in to your Tailscale account
tailscale status
```

In the Tailscale admin console (https://login.tailscale.com/admin/dns):
1. Turn on **MagicDNS**.
2. Under **HTTPS Certificates**, click **Enable HTTPS**.

---

## 3. Get the code

```bash
cd ~
git clone https://github.com/<your-account>/<your-repo>.git ftb
cd ~/ftb
```

The rest of this guide assumes the code is in `~/ftb` (`/home/<you>/ftb`).

---

## 4. Configure

```bash
cd ~/ftb
cp deploy/ftb-settings.example .env
cp deploy/ftb-settings.example .env.example   # optional: keep a local template copy
# make two strong passwords (letters/numbers only)
echo "root: $(openssl rand -hex 24)"; echo "app:  $(openssl rand -hex 24)"
nano .env
```

In `.env`, set:
- `MONGO_ROOT_PASSWORD` to the first password and `MONGO_APP_PASSWORD` to the second.
- `BACKUP_DIR` to, for example, `/home/<you>/ftb-backups`.
- `FTB_PORT`: keep 8080 unless that port is already in use.

Then lock the file down:

```bash
chmod 600 .env
```

> Use letters and numbers only for the passwords. Symbols such as `@ : / %` break the database connection address.
> The database user is created from these passwords **only on the first start**. If you change them later, see Troubleshooting.

---

## 5. First start

```bash
cd ~/ftb
docker compose up -d --build      # first build takes 5–15 minutes
docker compose ps                 # all three should show "running"/"healthy"
curl -s http://127.0.0.1:8080/api/households/TEST00   # expect {"detail":"Household code not found"}
```

Open http://127.0.0.1:8080 in the PC's browser. FTB should show the "Start a new household" screen.

---

## 6. Publish privately to your phones with Tailscale

```bash
sudo tailscale serve --bg 8080
tailscale serve status            # shows https://<pc-name>.<tailnet>.ts.net
```

This setting stays in place after reboots. To remove it: `sudo tailscale serve --https=443 off`.

On each phone:
1. Install **Tailscale** from the Play Store and sign in to the **same** Tailscale account (or share the PC with the other person's account from the admin console).
2. Turn Tailscale on, then open `https://<pc-name>.<tailnet>.ts.net` in Chrome.
3. One phone taps **Start a new household**. The other enters the code shown under **Edit → Household code**.
4. Optional: Chrome menu ⋮ → **Add to Home screen** gives you an app-style icon.

FTB is only reachable from devices signed in to your tailnet. It isn't on the public internet.

---

## 7. Daily operation

Run these from `~/ftb`:

| Task | Command |
|---|---|
| Status | `docker compose ps` |
| Stop (keeps all data) | `docker compose stop` |
| Start | `docker compose start` |
| Restart everything | `docker compose restart` |
| Restart one part | `docker compose restart backend` (or `web`, `mongo`) |
| Remove containers, **keep data** | `docker compose down` |
| Recreate after `down` | `docker compose up -d` |
| Live logs | `docker compose logs -f --tail=100` |
| Backend errors only | `docker compose logs backend --tail=200` |

All services use `restart: unless-stopped`, so they come back by themselves after a reboot or a crash.
Logs are rotated (5 × 10 MB per service).

> ⚠️ **Never** run `docker compose down -v` or `docker volume rm ftb_mongo-data`. They permanently delete the database.

---

## 8. Data persistence

- **Database:** stored in the Docker volume `ftb_mongo-data`, with MongoDB config in `ftb_mongo-config`. It survives `stop`, `restart`, `down`, rebuilds, image updates and reboots.
- **Backups:** written to `BACKUP_DIR` on the PC itself, outside all containers.
- **App code and settings:** `~/ftb` (code from Git) and `~/ftb/.env` (your settings, never sent to GitHub).
- **Phones:** each phone stores only its household code. All other data is on the PC.

Check the volume: `docker volume inspect ftb_mongo-data`.

---

## 9. Automatic nightly backups (14+ days kept)

`deploy/backup.sh` does four things:
1. Dumps the FTB database to `BACKUP_DIR/ftb-YYYY-MM-DD_HHMMSS.archive.gz`, a compressed `mongodump` archive.
2. Refuses to keep an empty or failed dump.
3. Deletes backups older than `BACKUP_RETENTION_DAYS` (14).
4. **Always keeps the 14 newest backups**, whatever their age.

Test it once by hand:

```bash
cd ~/ftb
./deploy/backup.sh
ls -lh ~/ftb-backups
```

Install the nightly timer, which runs at 02:30. If the PC was off at that time, it runs shortly after the next start-up.

```bash
cd ~/ftb
sed "s/YOUR_USER/$USER/g" deploy/systemd/ftb-backup.service | sudo tee /etc/systemd/system/ftb-backup.service >/dev/null
sudo cp deploy/systemd/ftb-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ftb-backup.timer

systemctl list-timers ftb-backup.timer       # shows next run
sudo systemctl start ftb-backup.service      # run a backup now via the timer job
journalctl -u ftb-backup.service -n 20       # backup log
```

If you cloned somewhere other than `~/ftb`, edit the paths in `/etc/systemd/system/ftb-backup.service`.

**Recommended:** copy `BACKUP_DIR` to a USB drive or another machine now and then. A backup on the same disk won't survive a disk failure.

---

## 10. Restoring a backup

```bash
cd ~/ftb
ls -1t ~/ftb-backups | head          # pick a file
./deploy/restore.sh ~/ftb-backups/ftb-2026-12-20_023012.archive.gz
# type RESTORE to confirm
```

The script works in four steps:
1. Takes a **safety backup** of the current data first.
2. Replaces all collections in the FTB database with the backup's contents.
3. Leaves other databases untouched.
4. Restarts the backend.

Afterwards, reload FTB on the phones.

### Restoring onto a brand-new PC (disaster recovery)

1. Follow sections 2–5 using the **same passwords in `.env`** (keep a copy of `.env` somewhere safe).
2. Copy your backup file(s) to the new PC.
3. Run `./deploy/restore.sh /path/to/backup.archive.gz`.
4. Set up Tailscale Serve again (section 6).

### Manual restore (without the script)

```bash
cd ~/ftb && set -a && source .env && set +a
docker compose exec -T mongo mongorestore -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin --nsInclude "$DB_NAME.*" --drop --archive --gzip < /path/to/backup.archive.gz
docker compose restart backend
```

---

## 11. Updating FTB from GitHub (database preserved)

After you push changes to GitHub:

```bash
cd ~/ftb
./deploy/update.sh
```

This takes a backup, runs `git pull --ff-only`, rebuilds the images, restarts the containers and cleans up old images.
The database volume isn't touched, and households and spends stay as they are.
Phones pick up the new version the next time the page loads.

To do the same steps by hand:

```bash
./deploy/backup.sh && git pull && docker compose up -d --build
```

**Rolling back a bad update:**

```bash
git log --oneline -5
git checkout <previous-commit>
docker compose up -d --build
# later, return to the latest version:
git checkout main && ./deploy/update.sh
```

Restore a backup only if the data itself was damaged.

---

## 12. Building your own Android APK (later, optional)

The APK must point to your Tailscale address, and each phone needs the Tailscale app switched on.
The application ID is **`com.tickell.fasttrackbudget`**. Android treats it as a new app: it installs alongside any old Emergent-built FTB rather than updating it, so uninstall the old one.

### Option A – Expo's cloud build service (easiest; free Expo account)

Needs Node.js 22 on the PC:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
cd ~/ftb/frontend
npm install -g eas-cli
yarn install
eas login                       # your own expo.dev account
eas build:configure             # choose Android; creates eas.json
```

Edit `frontend/eas.json` and add an APK profile with your backend address:

```json
{
  "build": {
    "apk": {
      "android": { "buildType": "apk" },
      "env": { "EXPO_PUBLIC_BACKEND_URL": "https://<pc-name>.<tailnet>.ts.net" }
    }
  }
}
```

Merge this into the file `eas build:configure` created; keep its other sections. Then:

```bash
eas build -p android --profile apk
```

When the build finishes, download the `.apk` from the link it prints. Copy it to each phone and install it: allow "Install unknown apps" for Files or Chrome, and tap "Install anyway" if Play Protect warns.
Expo creates and keeps the signing key for you. Keep using the same Expo account so later updates install over the top.

### Option B – Build entirely on the PC (no Expo account)

```bash
sudo apt install -y openjdk-17-jdk
# Install Android Studio (Software Manager, Flatpak, or developer.android.com), open it once
# and install the Android SDK, then:
export ANDROID_HOME=$HOME/Android/Sdk
cd ~/ftb/frontend
yarn install
EXPO_PUBLIC_BACKEND_URL=https://<pc-name>.<tailnet>.ts.net npx expo prebuild -p android --clean
keytool -genkeypair -v -keystore ~/ftb-release.jks -alias ftb -keyalg RSA -keysize 2048 -validity 10000
```

1. Set up release signing with `~/ftb-release.jks` in `android/app/build.gradle`. Follow the "Generating an upload key" steps at https://reactnative.dev/docs/signed-apk-android.
2. Build the APK:

```bash
cd android
EXPO_PUBLIC_BACKEND_URL=https://<pc-name>.<tailnet>.ts.net ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

**Back up `~/ftb-release.jks` and its password.** Without them you can't update the installed app.
The `frontend/android` folder is generated. Don't commit it.

---

## 13. Database reference

The connection string is built by `docker-compose.yml`:
`mongodb://MONGO_APP_USER:MONGO_APP_PASSWORD@mongo:27017/DB_NAME?authSource=DB_NAME`

Database users:
- **Root** (`MONGO_ROOT_USER`, admin database): used only for backups and restores.
- **App** (`MONGO_APP_USER`): `readWrite` on `DB_NAME` only. It's created on first start by `deploy/mongo-init/01-create-app-user.js`.

| Collection | Purpose | Fields | Indexes |
|---|---|---|---|
| `households` | One per household code | `code`, `name`, `created_at` | `code` (unique) |
| `categories` | Categories and weekly budgets | `id`, `household`, `name`, `budget`, `order` | `id` (unique); `household`+`order` |
| `spends` | Each spend | `id`, `household`, `category_id`, `amount`, `note`, `by`, `date` (YYYY-MM-DD), `created_at` | `id` (unique); `household`+`date` |
| `week_budgets` | Snapshot of each week's budgets (keeps history accurate; past weeks without one show $0) | `household`, `start` (Monday), `categories[]` (`id`, `name`, `budget`), `updated_at` | `household`+`start` (unique) |

The backend creates the indexes automatically at start-up.
MongoDB 7 needs a CPU with AVX support (any Intel/AMD desktop from about 2011 onwards). On an older CPU, change `image: mongo:7.0` to `mongo:4.4`.

To open a database shell:

```bash
cd ~/ftb && set -a && source .env && set +a
docker compose exec mongo mongosh -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin "$DB_NAME"
```

---

## 14. Security notes

- **Network:** FTB listens only on `127.0.0.1`. Tailscale Serve makes it available over HTTPS **only** to devices in your tailnet. MongoDB has no published port.
- **Household code:**
  - It works like a shared password: anyone holding it can read and change that household.
  - Codes are 6 random characters (A–Z, 0–9), made with a secure random generator.
  - nginx limits create/join attempts to 10 per minute and other API calls to 5 per second, per address, which makes guessing impractical.
  - Behind Tailscale Serve, every phone arrives from the same address, so these limits are shared by everyone in your tailnet. That's plenty for one household.
  - Only share the code between your own phones.
- **CORS:** off by default. The app and API share one address, so cross-site access isn't needed. Set `CORS_ORIGINS` only if you serve the web app from a different address.
- **Secrets:** all passwords live only in `~/ftb/.env` (`chmod 600`), and `.env` is git-ignored. The app's code contains no secrets; its only setting is the backend address.
- **Errors:** unexpected server errors are logged in full (`docker compose logs backend`), but phones only see "Server error, please try again".
- **Updates:** about once a month, run `sudo apt update && sudo apt upgrade` and `docker compose pull mongo && docker compose up -d` to get security fixes.

---

## 15. Troubleshooting

| Problem | Fix |
|---|---|
| `permission denied ... docker.sock` | Log out and back in after `usermod -aG docker`. |
| `set MONGO_... in .env` error | `.env` is missing or incomplete. Copy it from `deploy/ftb-settings.example`. |
| Backend keeps restarting, log shows `Authentication failed` | The passwords in `.env` changed after the first start. Either put the old ones back, or (⚠️ deletes data – restore from backup afterwards) `docker compose down && docker volume rm ftb_mongo-data && docker compose up -d`. |
| Phone can't open the address | Check Tailscale is ON on the phone, `tailscale serve status` on the PC, and `docker compose ps`. |
| "Too many requests" (429) | The rate limit was hit. Wait a minute. |
| Port 8080 in use | Change `FTB_PORT` in `.env`, run `docker compose up -d`, then `sudo tailscale serve --bg <new port>`. |
| Web build fails during `docker compose build` | Run `docker compose build --no-cache web` and check your internet connection. |

---

## 16. What changed when FTB left Emergent

These changes affect hosting and setup only. FTB's screens, calculations and household structure are unchanged.

- **Removed:**
  - `emergentintegrations` and about 20 unused Python packages from `backend/requirements.txt`.
  - The Emergent install-checker hook (`preinstall`) from `frontend/package.json`. The files in `frontend/scripts/cmd-guard*`, `install-guard.sh` and `sync-shims.sh` are no longer used and can be deleted.
- **Backend:**
  - CORS is now controlled by the `CORS_ORIGINS` setting (off when empty) instead of allowing every site.
  - Household codes are made with Python's `secrets` module.
  - A catch-all error handler and a `LOG_LEVEL` setting were added.
- **App ID:** changed to `com.tickell.fasttrackbudget` (Android `package` and iOS `bundleIdentifier` in `frontend/app.json`).
- **Leftovers you can delete:**
  - `.emergent/`, `memory/`, `test_reports/`, `tests/`.
  - The Emergent preview lines in `frontend/.env` (`EXPO_TUNNEL_SUBDOMAIN`, `EXPO_PACKAGER_*`, `METRO_CACHE_ROOT`, `EXPO_USE_FAST_RESOLVER`) and the old preview address in `EXPO_PUBLIC_BACKEND_URL`. The Docker build ignores these `.env` files.
- **For local development without Docker:**
  - Backend: `cd backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt`, then create `backend/.env` with `MONGO_URL` and `DB_NAME`, and run `uvicorn server:app --reload --port 8001`.
  - App: `cd frontend && yarn install && EXPO_PUBLIC_BACKEND_URL=http://localhost:8001 npx expo start --web`, with `CORS_ORIGINS=http://localhost:8081` set for the backend.
