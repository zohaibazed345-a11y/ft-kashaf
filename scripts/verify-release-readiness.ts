import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectIdentityTypeFromNumber,
  validateSaudiIdentity,
  verifySaudiCivilChecksum,
} from '../src/lib/compliance/ksa-validators';
import {
  formatDualSaudiPlate,
  validateChassisVin,
  validateSaudiCrNumber,
  validateSaudiPlate,
  validateSaudiSequenceNumber,
} from '../src/lib/compliance/ksa-plates';
import { generateKashafManifestNumber } from '../src/lib/compliance/ksa-corridors';
import { computeManifestSha256 } from '../src/lib/pdf/qr-hash';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

async function run() {
  console.log('Running FT Kashaf Phase 19 Release Readiness Verification...\n');

  // 1. Saudi National ID & Iqama Checksum / Format
  assert.equal(verifySaudiCivilChecksum('1000000008'), true, 'Valid National ID checksum');
  assert.equal(verifySaudiCivilChecksum('1000000009'), false, 'Invalid National ID checksum');
  assert.equal(
    validateSaudiIdentity('NATIONAL_ID', '1000000008').valid,
    true,
    'National ID validation'
  );
  assert.equal(
    validateSaudiIdentity('IQAMA', '2000000006').valid,
    true,
    'Iqama validation'
  );
  assert.equal(
    validateSaudiIdentity('BORDER_NUMBER', '3123456789').valid,
    true,
    'Border number validation'
  );
  assert.equal(
    validateSaudiIdentity('PASSPORT', 'AB123456', 'Saudi Arabia').valid,
    true,
    'Passport validation with nationality'
  );
  assert.equal(
    validateSaudiIdentity('PASSPORT', 'AB123456', '').valid,
    false,
    'Passport requires nationality'
  );
  assert.equal(detectIdentityTypeFromNumber('2000000006'), 'IQAMA');
  console.log('  [PASS] KSA Identity Checksum & Format Validators');

  // 2. Dual-Language Saudi Plate, VIN, Sequence & CR
  const plate = formatDualSaudiPlate('1234', 'ABJ');
  assert.equal(plate.plateEn, 'ABJ 1234');
  assert.equal(plate.plateAr, 'أ ب ح ١٢٣٤');
  assert.equal(validateSaudiPlate(plate.plateEn, plate.plateAr).valid, true);
  assert.equal(validateChassisVin('WDB9634031L984512'), true);
  assert.equal(validateChassisVin('INVALIDVIN123'), false);
  assert.equal(validateSaudiSequenceNumber('748291045'), true);
  assert.equal(validateSaudiCrNumber('1010458921'), true);
  assert.equal(validateSaudiCrNumber('9010458921'), false);
  console.log('  [PASS] Dual-Language Saudi Plate, VIN, Sequence & CR Validators');

  // 3. Deterministic SHA-256 Hash & Kashaf Serial Format
  const serial = generateKashafManifestNumber(new Date('2026-11-21T00:00:00Z'), 42);
  assert.match(serial, /^KSH-20261121-00042$/);

  const hashPayload = {
    manifestNumber: serial,
    companyId: '00000000-0000-4000-8000-000000000001',
    driverId: '00000000-0000-4000-8000-000000000002',
    vehicleId: '00000000-0000-4000-8000-000000000003',
    originCity: 'Riyadh',
    destinationCity: 'Dammam',
    borderCrossing: null,
    cargoDescriptionAr: 'بضائع عامة',
    totalWeightKg: 12500,
    sealNumber: 'S-100',
    status: 'ISSUED',
  };
  const h1 = await computeManifestSha256(hashPayload);
  const h2 = await computeManifestSha256(hashPayload);
  assert.equal(h1.length, 64);
  assert.equal(h1, h2, 'SHA-256 hash must be deterministic');
  console.log('  [PASS] Deterministic SHA-256 Hash & Kashaf Serial Format');

  // 4. Bilingual Dictionary Parity (en-US.json vs ar-SA.json)
  const enJson = JSON.parse(
    fs.readFileSync(path.resolve('src/locales/en-US.json'), 'utf8')
  ) as Record<string, unknown>;
  const arJson = JSON.parse(
    fs.readFileSync(path.resolve('src/locales/ar-SA.json'), 'utf8')
  ) as Record<string, unknown>;
  assert.deepEqual(
    flattenKeys(enJson),
    flattenKeys(arJson),
    'en-US.json and ar-SA.json must have identical keys'
  );
  console.log('  [PASS] Bilingual Dictionary Parity (en-US.json === ar-SA.json)');

  // 5. Zero-Demo-Data Security Scan
  const scannedFiles = [
    'src/app/login/page.tsx',
    'src/app/api/v1/auth/route.ts',
    'src/db/seed.ts',
  ];
  const forbiddenPatterns = [
    'DEMO_ACCOUNTS',
    'Admin@Kashaf2026',
    'Driver@Kashaf2026',
    'fillQuickRole',
  ];
  for (const relPath of scannedFiles) {
    const content = fs.readFileSync(path.resolve(relPath), 'utf8');
    for (const token of forbiddenPatterns) {
      assert.equal(
        content.includes(token),
        false,
        `Forbidden demo token "${token}" found in ${relPath}`
      );
    }
  }
  console.log('  [PASS] Zero-Demo-Data Security Scan');

  console.log('\nAll Phase 19 release readiness checks passed!');
}

run().catch((err: unknown) => {
  console.error('\nVerification failed:', err);
  process.exit(1);
});
