# FT International Services — Kashaf Platform Release Runbook

This runbook covers production deployment of the **Unified Cloud Core (GitHub + Vercel)** and generation of the **Signed Native Android APK (`FT Kashaf`)** via Capacitor.

---

## 1. Required Vercel Environment Variables

Configure the following environment variables in **Vercel Project Settings → Environment Variables** (Production & Preview):

| Variable | Description |
| :--- | :--- |
| `POSTGRES_URL` | Vercel Postgres pooled connection string (`sslmode=require`) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob storage read/write token for Kashaf PDFs & signatures |
| `JWT_SECRET` | High-entropy 256-bit secret for HMAC-SHA256 session & 7-day offline tokens |
| `NEXT_PUBLIC_APP_URL` | Public production base URL (e.g. `https://kashaf.ftinternational.sa`) |

### Optional One-Time Operator Bootstrap (Zero Demo Data Policy)
The platform ships with **zero demo data**. To bootstrap your initial production company and `ADMIN` account once after pushing the schema, set these variables locally and run `npm run db:seed`:

```bash
BOOTSTRAP_COMPANY_NAME_AR="شركة إف تي للخدمات الدولية"
BOOTSTRAP_COMPANY_NAME_EN="FT International Services"
BOOTSTRAP_CR_NUMBER="1010XXXXXX"
BOOTSTRAP_TGA_LICENSE="TGA-FRT-YYYY-XXXXX"
BOOTSTRAP_ADMIN_EMAIL="admin@yourdomain.sa"
BOOTSTRAP_ADMIN_PASSWORD="StrongOperatorPassword!"
BOOTSTRAP_ADMIN_MOBILE="+9665XXXXXXXX"
```

---

## 2. Database Push & Vercel Cloud Deployment

1. Push the repository to GitHub and import into Vercel.
2. Link Vercel Postgres and Vercel Blob stores to the project.
3. Push the Drizzle ORM schema to Vercel Postgres:
   ```bash
   npx drizzle-kit push
   ```
4. (First-time setup only) Bootstrap the initial company and `ADMIN` operator:
   ```bash
   npm run db:seed
   ```
5. Verify pre-deploy checks locally:
   ```bash
   npm run verify:release
   npx tsc --noEmit
   npm run build
   ```
6. Deploy to Vercel (`main` branch auto-deploy or `vercel --prod`).

---

## 3. Signed Native Android APK Build (Capacitor)

Prerequisites: **JDK 17+**, **Android Studio**, and **Android SDK Platform Tools** (`zipalign`, `apksigner`).

1. Initialize the native Android wrapper (first time only):
   ```bash
   npx cap add android
   ```
2. Export static web assets and copy into Android:
   ```bash
   npm run build:apk
   npx cap sync android
   ```
3. Configure Android permissions in `android/app/src/main/AndroidManifest.xml` for `@capacitor/geolocation`, `@capacitor/camera`, `@capacitor/filesystem`, and `@capacitor/network`.
4. Build the release APK via Gradle (or Android Studio → **Build → Generate Signed Bundle / APK**):
   ```bash
   cd android
   ./gradlew assembleRelease
   ```
5. Align and sign the APK with your production keystore:
   ```bash
   zipalign -v -p 4 app/build/outputs/apk/release/app-release-unsigned.apk FT-Kashaf-aligned.apk
   apksigner sign --ks ft-kashaf-release.jks --out FT-Kashaf-signed.apk FT-Kashaf-aligned.apk
   apksigner verify --verbose FT-Kashaf-signed.apk
   ```

---

## 4. Post-Launch Operational Verification Checklist

- [ ] **Authentication & RBAC (`/login`)**: Sign in as `ADMIN` and `DRIVER`; verify `DRIVER` is restricted from `/dashboard`, `/fleet`, `/drivers`, `/live-map`, `/manifests`, `/settings`.
- [ ] **7-Day Offline Persistence**: Sign in as `DRIVER`, enable Airplane Mode, reload `/driver`, and verify session remains active.
- [ ] **Driver 4-Step Wizard (`/driver`)**: Complete Steps 1–4 offline, draw signature, capture GPS, generate A4 Kashaf PDF, save locally (`FT_Kashaf_Manifests/`), and verify outbox badge increments.
- [ ] **Two-Way Sync & Checkpoint Verification**: Reconnect network, confirm auto-sync pushes to `/api/v1/sync/push`, archive PDF to Vercel Blob, and scan/visit `/api/v1/verify/<sha256Hash>` to confirm `verified: true`.
- [ ] **Live Fleet Map (`/live-map`)**: Confirm free OpenStreetMap tiles load, driver markers appear with `MOVING` / `IDLE` / `OFFLINE` colors, and 12-second polling updates live.
- [ ] **Admin Governance**: Verify `/fleet` dual-language plate CRUD, `/drivers` 30-day compliance watchdog & driver login provisioning, `/manifests` CSV export & SHA-256 verification, and `/settings` company Sajil/TGA updates.
