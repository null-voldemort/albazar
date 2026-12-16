import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {classifyClamdResponse} from '../server/src/services/clamavProtocol.ts';
import {EvidenceMalwareDetectedError, EvidenceScannerUnavailableError} from '../server/src/services/evidenceScannerErrors.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const openapi = JSON.parse(read('docs/openapi.json'));

test('Phase 17 migration, scanner and private storage are registered', () => {
  const migrationIndex = read('server/src/db/migrations/index.ts');
  assert.ok(migrationIndex.includes("17_private_trust_evidence"));
  assert.ok(migrationIndex.includes('m17'));
  const scanner = read('server/src/services/evidenceScanner.ts');
  assert.ok(scanner.includes('zINSTREAM\\0'));
  assert.ok(scanner.includes('EvidenceMalwareDetectedError'));
  assert.ok(scanner.includes('EvidenceScannerUnavailableError'));
  const controller = read('server/src/controllers/trustEvidenceController.ts');
  assert.ok(controller.includes('actualHash !== row.sha256'));
  assert.ok(controller.includes('TRUST_EVIDENCE_INTEGRITY_FAILURE'));
  const storage = read('server/src/services/privateEvidenceStorage.ts');
  assert.ok(storage.includes("'wx', 0o600"));
  assert.ok(storage.includes('listObjects'));
  assert.ok(!storage.includes('express.static'));
});

test('evidence uploads are disabled by default and require a configured scanner', () => {
  const config = read('server/src/config.ts');
  assert.ok(config.includes("process.env.EVIDENCE_UPLOADS_ENABLED === 'true'"));
  assert.ok(config.includes('EVIDENCE_UPLOADS_ENABLED=true requires EVIDENCE_CLAMAV_HOST'));
  assert.ok(read('.env.example').includes('EVIDENCE_UPLOADS_ENABLED=false'));
  const routes = [read('server/src/routes/accountRoutes.ts'), read('server/src/routes/sellerRoutes.ts'), read('server/src/routes/adminRoutes.ts')].join('\n');
  assert.ok(routes.includes('evidenceUploadLimiter'));
});

test('retention and evidence backup sidecars are implemented and documented', () => {
  const maintenance = read('server/src/services/trustEvidenceMaintenance.ts');
  assert.ok(maintenance.includes('expires_at <= datetime'));
  assert.ok(maintenance.includes('orphaned'));
  const backup = read('server/src/services/backup.ts');
  assert.ok(backup.includes('createEvidenceSnapshot'));
  assert.ok(backup.includes('SHA-256') || backup.includes('sha256'));
  assert.ok(backup.includes("'.evidence'"));
  assert.ok(backup.includes('evidence-objects'));
  assert.ok(backup.includes('pruneEvidenceBackupBlobs'));
  assert.ok(backup.includes('verifyEvidenceBackupSnapshot'));
  assert.ok(backup.includes('evidenceProblems'));
  const api = read('docs/API.md');
  assert.ok(api.includes('Restore the `.db`, matching `.evidence` sidecar'));
});

test('all private evidence policy routes return the JSON policy schema', () => {
  for (const route of [
    '/api/account/trust/evidence-policy',
    '/api/seller/trust/evidence-policy',
    '/api/admin/trust/evidence-policy',
  ]) {
    const response = openapi.paths[route].get.responses['200'];
    assert.equal(response.content['application/json'].schema.$ref, '#/components/schemas/TrustEvidencePolicyResponse');
    assert.equal(response.content['application/octet-stream'], undefined);
  }
});

test('every trust evidence API operation has a unique operationId and matches route source', () => {
  const ids = new Set<string>();
  const expected = [
    ['GET','/api/account/trust/evidence-policy'], ['GET','/api/account/trust/evidence/{id}'],
    ['GET','/api/account/support/tickets/{id}/evidence'], ['POST','/api/account/support/tickets/{id}/evidence'],
    ['GET','/api/account/disputes/{id}/evidence'], ['POST','/api/account/disputes/{id}/evidence'],
    ['GET','/api/seller/trust/evidence-policy'], ['GET','/api/seller/trust/evidence/{id}'],
    ['GET','/api/seller/disputes/{id}/evidence'], ['POST','/api/seller/disputes/{id}/evidence'],
    ['GET','/api/admin/trust/evidence-policy'], ['GET','/api/admin/trust/evidence/{id}'],
    ['GET','/api/admin/trust/tickets/{id}/evidence'], ['POST','/api/admin/trust/tickets/{id}/evidence'],
    ['GET','/api/admin/trust/disputes/{id}/evidence'], ['POST','/api/admin/trust/disputes/{id}/evidence'],
  ] as const;
  for (const [method,pathName] of expected) {
    const operation = openapi.paths[pathName][method.toLowerCase()];
    assert.ok(operation, `${method} ${pathName} is missing from OpenAPI`);
    assert.ok(operation.operationId, `${method} ${pathName} needs operationId`);
    assert.ok(!ids.has(operation.operationId), `duplicate operationId ${operation.operationId}`);
    ids.add(operation.operationId);
    if (pathName.endsWith('/evidence') && method === 'GET' && pathName.includes('/support/tickets/')) {
      assert.ok(!operation.responses['201'], 'GET list route must not document upload response');
    }
    if (pathName.endsWith('/evidence') && method === 'POST') {
      assert.ok(operation.responses['201'], 'POST upload route must document 201');
      assert.ok(!operation.responses['200'], 'POST upload route must not document list response');
      assert.ok(operation.responses['422'] && operation.responses['503'], 'POST upload route must document scan failure modes');
    }
  }
  const account = read('server/src/routes/accountRoutes.ts');
  const seller = read('server/src/routes/sellerRoutes.ts');
  const admin = read('server/src/routes/adminRoutes.ts');
  for (const fragment of ['/support/tickets/:id/evidence','/disputes/:id/evidence','/trust/evidence/:id']) assert.ok(account.includes(fragment));
  for (const fragment of ['/disputes/:id/evidence','/trust/evidence/:id']) assert.ok(seller.includes(fragment));
  for (const fragment of ['/trust/tickets/:id/evidence','/trust/disputes/:id/evidence','/trust/evidence/:id']) assert.ok(admin.includes(fragment));
});


test('ClamAV INSTREAM responses correctly handle NUL-terminated daemon replies', () => {
  assert.equal(classifyClamdResponse('stream: OK\0'), 'clean');
  assert.throws(() => classifyClamdResponse('stream: Eicar-Test-Signature FOUND\0'), EvidenceMalwareDetectedError);
  assert.throws(() => classifyClamdResponse('stream: INTERNAL ERROR\0'), EvidenceScannerUnavailableError);
  assert.throws(() => classifyClamdResponse(''), EvidenceScannerUnavailableError);
});

test('evidence downloads normalize the filename using the stored verified content type', () => {
  const controller = read('server/src/controllers/trustEvidenceController.ts');
  assert.ok(controller.includes('safeOriginalFilename(row.original_filename, row.content_type)'));
  assert.ok(controller.includes('const asciiFilename = filename.replace'));
  assert.ok(controller.includes("filename*=UTF-8''${encodeURIComponent(filename)}"));
  assert.ok(!controller.includes('safeOriginalFilename(row.original_filename).replace'));
});
