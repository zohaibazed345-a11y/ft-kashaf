# FT Kashaf Platform — Production Technical Architecture

## 1. Platform Overview
**FT Kashaf** is a bilingual (English / Arabic / Urdu) Umrah & Speciality Transport manifest (Kashaf) and live fleet governance platform built for **FT International Services** (`شركة اف تي انترناشونال سيرفيسز`).

- **Production Cloud Core:** Next.js 15 (App Router) on Vercel (`https://ft-kashaf-app.vercel.app`)
- **Primary Database:** Neon / Vercel Postgres + Drizzle ORM (`src/db/schema.ts`)
- **Object Storage:** Vercel Blob (archived 4-page Kashaf PDFs & signatures)
- **AI Multimodal Pipeline:** Google Gemini (`gemini-3.5-flash-lite`) with alternate-day key rotation (`GEMINI_API_KEY` / `GEMINI_API_KEY_2`) and key-first failover for passport/document OCR (`/api/v1/passengers/extract`) and universal multilingual voice co-pilot (`/api/v1/voice/copilot`)
- **Offline Storage & Telemetry:** Dexie IndexedDB (`FTKashafOfflineDB`) + native Android `LocationForegroundService.java` (500-point SQLite/SharedPreferences offline GPS buffer with `ConnectivityManager.NetworkCallback` auto-flush)

---

## 2. Official Operator & 6-Vehicle TGA Fleet Registry
Canonical registry defined in [`src/lib/compliance/ft-official-fleet.ts`](../src/lib/compliance/ft-official-fleet.ts) and idempotently seeded via [`src/db/seed.ts`](../src/db/seed.ts):

- **Operator:** FT International Services (`شركة اف تي انترناشونال سيرفيسز`)
- **Unified / CR Number:** `7054629014`
- **TGA Activity:** Speciality Transport (`النقل المتخصص`)
- **TGA License:** `35/00009764` • City: `Nufi / نفي` • Issue: `2026-11-05` • Expiry: `2029-11-05`

| # | Plate (EN) | Plate (AR) | Vehicle | Year | Color | TGA Operation Card | Card Validity |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| 1 | `2670-NTA` | `٢٦٧٠ أ ط ن` | Hyundai STARIA | 2022 | `رمادي` (Grey) | `35-00065886` | `2026-11-05` → `2027-11-07` |
| 2 | `3957-ATA` | `٣٩٥٧ أ ط أ` | Hyundai STARIA | 2022 | `اسود` (Black) | `35-00065885` | `2026-11-05` → `2027-11-07` |
| 3 | `6677-KDA` | `٦٦٧٧ أ د ك` | Hyundai STARIA | 2022 | `اسود` (Black) | `35-00065884` | `2026-11-05` → `2027-11-07` |
| 4 | `8117-SXA` | `٨١١٧ أ ص س` | Hyundai STARIA | 2023 | `رصاصي` (Grey/Silver) | `35-00065883` | `2026-11-05` → `2027-11-07` |
| 5 | `6846-STA` | `٦٨٤٦ أ ط س` | Hyundai STARIA | 2022 | `اسود` (Black) | `35-00065882` | `2026-11-05` → `2027-11-07` |
| 6 | `6845-STA` | `٦٨٤٥ أ ط س` | Hyundai STARIA | 2022 | `اسود` (Black) | `35-00065881` | `2026-11-05` → `2027-11-07` |

---

## 3. Dual Side-by-Side Android Applications (Capacitor Product Flavors)
Configured in [`android/app/build.gradle`](../android/app/build.gradle) so both apps install side-by-side on the same Android device:

1. **Standard Driver App — `FT Kashaf` (`com.ftinternational.kashaf`)**
   - Start route: `/driver`
   - Gradle task: `.\gradlew.bat assembleStandardRelease` → `ft-kashaf-release.apk`
   - Features: 1-page Umrah Kashaf builder, 12 preset KSA corridors, passenger OCR drawer, 16-point safety inspection, signature pad, WhatsApp & PDF sharing, and native background GPS tracking.
2. **Voice Co-Pilot App — `FT Kashaf Voice` (`com.ftinternational.kashaf.voice`)**
   - Start route: `/driver-voice`
   - Gradle task: `.\gradlew.bat assembleVoiceRelease` → `ft-kashaf-voice-release.apk`
   - Features: Standard `/driver`-aligned UI with pinned animated Voice Assistant dock, universal multimodal audio understanding (any spoken language/dialect) → concise **English-only Male Voice** responses via 3-layer TTS (`window.FtNativeTts` Android `TextToSpeech` bridge, `/api/v1/voice/tts` MP3 proxy, browser `speechSynthesis` fallback), unrestricted custom origin/destination acceptance, 1-tap extracted-passenger customer picker, and signature-free flow (renders **Digitally Verified / معتمد إلكترونياً** on the 4-page PDF).

---

## 4. KSA Corridors, Checkpoints & 4-Page Bilingual Kashaf PDF
- **KSA Corridors Engine (`src/lib/compliance/ksa-corridors.ts`):** Covers **39 Saudi cities/hubs** across all regions (Makkah, Madinah, Riyadh, Eastern, Qassim, Asir, Tabuk, Hail, Al-Jouf, Northern Borders, Jazan, Najran, Al-Baha) and **29 authentic MOI/TGA/Miqat/Border checkpoints** with automatic bilingual route & multi-leg checkpoint resolution (`resolveCheckpointsForRoute`, `resolveCheckpointsForLegs`).
- **Unified 4-Page Bilingual A4 PDF (`src/lib/pdf/kashaf-pdf.ts` & `src/lib/pdf/build-driver-kashaf-input.ts`):**
  - Shared identically by `/driver`, `/driver-voice`, and Admin PDF exports.
  - Embeds company logo, official stamp, SHA-256 verification QR code (`/api/v1/verify/[hash]`), Page 1 summary & approval block, Page 2 driver/vehicle/TGA license/operation card details, Page 3 passenger manifest (up to 45 pilgrims), and Page 4 16-point safety inspection & driver declaration.

---

## 5. Optional External Webhook Sync
- [`src/lib/sync/apps-script-webhook.ts`](../src/lib/sync/apps-script-webhook.ts) contains **no hardcoded fallback URL**.
- External Google Apps Script mirroring fires **only** when `APPS_SCRIPT_WEBHOOK_URL` is explicitly configured and `APPS_SCRIPT_SYNC_ENABLED !== 'false'`.
- `operatingCardNumber` is sanitized via `sanitizeOperatingCardNumber(...)` to always transmit the vehicle's official TGA Operation Card and never fall back to a 10-digit driver Iqama/ID.
