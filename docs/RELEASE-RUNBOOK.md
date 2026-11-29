# FT International Services — Kashaf Platform Release Runbook

This runbook covers production deployment of the **Unified Cloud Core (GitHub + Vercel)** and generation of the **Dual Signed Native Android APKs (`FT Kashaf` + `FT Kashaf Voice`)** via Capacitor. See [TECHNICAL_ARCHITECTURE.md](./TECHNICAL_ARCHITECTURE.md) for the full system architecture and official 6-vehicle TGA fleet registry.

---

## 1. Required Vercel Environment Variables

Configure the following environment variables in **Vercel Project Settings → Environment Variables** (Production & Preview):

| Variable | Description |
| :--- | :--- |
| `POSTGRES_URL` | Neon / Vercel Postgres pooled connection string (`sslmode=require`) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob storage read/write token for Kashaf PDFs & signatures |
| `JWT_SECRET` | High-entropy 256-bit secret for HMAC-SHA256 session tokens |
| `NEXT_PUBLIC_APP_URL` | Public production base URL (`https://ft-kashaf-app.vercel.app`) |
| `GEMINI_API_KEY` / `GEMINI_API_KEY_2` | Gemini (`gemini-3.5-flash-lite`) OCR & Voice Co-Pilot keys (alternate-day rotation + key-first failover) |
| `APPS_SCRIPT_WEBHOOK_URL` *(optional)* | Explicit Google Apps Script webhook URL; mirroring is disabled when unset or `APPS_SCRIPT_SYNC_ENABLED=false` |

### Operator & 6-Vehicle TGA Fleet Seed
`npm run db:seed` idempotently upserts **FT International Services** (`شركة اف تي انترناشونال سيرفيسز`, CR `7054629014`, TGA License `35/00009764`, City `Nufi / نفي`, `2026-11-05` → `2029-11-05`), the `ADMIN` account, and all **6 official Hyundai STARIA vehicles** (`35-00065881`–`35-00065886`, `2026-11-05` → `2027-11-07`).

```bash
BOOTSTRAP_ADMIN_EMAIL="admin@ftinternational.sa"
BOOTSTRAP_ADMIN_PASSWORD="StrongOperatorPassword!"
BOOTSTRAP_ADMIN_MOBILE="+9665XXXXXXXX"
```

---

## 2. Database Push & Vercel Cloud Deployment

1. Push schema updates to Neon / Vercel Postgres:
   ```bash
   npx drizzle-kit push
   ```
2. Run seed/upsert when provisioning or refreshing fleet defaults:
   ```bash
   npm run db:seed
   ```
3. Verify pre-deploy checks locally:
   ```bash
   npm run type-check
   npm run build
   ```
4. Push to `origin main` (Vercel auto-deploys `main`).

---

## 3. Dual Signed Native Android APK Builds (Capacitor)

Prerequisites: **JDK 17** and **Android SDK Platform Tools**. Signing credentials live locally in `android/keystore.properties` (git-ignored).

1. Sync Capacitor Android assets & plugins:
   ```bash
   npx cap sync android
   ```
2. Build both signed release product flavors:
   ```powershell
   cd android
   .\gradlew.bat assembleStandardRelease assembleVoiceRelease
   ```
3. Output APKs:
   - **Standard Driver App (`com.ftinternational.kashaf` / `/driver`):**
     `android\app\build\outputs\apk\standard\release\app-standard-release.apk` → `ft-kashaf-release.apk`
   - **Voice Co-Pilot App (`com.ftinternational.kashaf.voice` / `/driver-voice`):**
     `android\app\build\outputs\apk\voice\release\app-voice-release.apk` → `ft-kashaf-voice-release.apk`

---

## 4. Post-Launch Operational Verification Checklist

- [ ] **Authentication & RBAC (`/login`)**: Verify `ADMIN` access to `/dashboard`, `/fleet`, `/drivers`, `/live-map`, `/manifests`, `/routes`, `/settings` and `DRIVER` session approval flow.
- [ ] **Official 6-Vehicle TGA Registry**: Verify `/fleet`, `/driver`, `/driver-voice`, and generated 4-page PDFs show `35/00009764` (`Nufi`) and exact Operation Cards `35-00065881`–`35-00065886`.
- [ ] **Standard Driver App (`/driver`)**: Create a Kashaf with 16-point safety inspection, signature, GPS stamp, and verify 4-page PDF + `/api/v1/verify/<sha256Hash>`.
- [ ] **Voice Co-Pilot App (`/driver-voice`)**: Test multilingual voice input → English-only Male TTS playback (`FtNativeTts` + `/api/v1/voice/tts`), custom origin/destination acceptance, 1-tap customer selection, and signature-free **Digitally Verified** 4-page PDF.
- [ ] **Live Fleet Map (`/live-map`)**: Confirm smooth marker updates, independent per-driver trails, and stale `MOVING` → `IDLE` → `OFFLINE` transitions.
