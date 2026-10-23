# Nonclinical topology experiment. Two simulated clients, no OS trust changes.
param([string]$TestFile)
$ErrorActionPreference = 'Stop'
$oldCertificate = $env:EOPD_DESIGN_TEST_CERT
$oldKey = $env:EOPD_DESIGN_TEST_KEY
$certificateKey = [System.Security.Cryptography.RSA]::Create(2048)
$request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=clinic.test', $certificateKey, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$names.AddDnsName('clinic.test')
$request.CertificateExtensions.Add($names.Build())
$certificate = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddHours(1))
$env:EOPD_DESIGN_TEST_CERT = $certificate.ExportCertificatePem()
$env:EOPD_DESIGN_TEST_KEY = $certificateKey.ExportRSAPrivateKeyPem()
try {
if ($TestFile) {
  & node --env-file-if-exists=.env --import tsx --test $TestFile
  if ($LASTEXITCODE -ne 0) { throw 'LAN TLS integration test failed.' }
} else {
@'
import assert from 'node:assert/strict';
import { createServer, get, Agent } from 'node:https';
import { readFile } from 'node:fs/promises';
const cert = process.env.EOPD_DESIGN_TEST_CERT, key = process.env.EOPD_DESIGN_TEST_KEY;
const index = await readFile('../client/dist/index.html');
const paths = [...index.toString().matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(match => match[1]);
assert.ok(paths.length > 0, 'Run npm run build from the repository root first.');
const assets = new Map([['/', index]]);
for (const path of paths) assets.set(path, await readFile(`../client/dist${path}`));
const server = createServer({ cert, key }, (request, response) => {
  const body = assets.get(request.url);
  response.writeHead(body ? 200 : 404, { 'cache-control': 'no-store' });
  response.end(body ?? 'Not found');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const agents = [new Agent({ ca: cert }), new Agent({ ca: cert }), new Agent()];
const fetchLocal = (agent, hostname = 'clinic.test', path = '/') => new Promise((resolve, reject) => {
  const req = get({ hostname, port: server.address().port, path, agent, timeout: 3000,
    lookup: (_name, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]),
  }, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks) }));
  });
  req.on('error', reject);
  req.on('timeout', () => req.destroy(new Error('Request timed out')));
});
try {
  for (const agent of agents.slice(0, 2)) {
    assert.deepEqual((await fetchLocal(agent)).body, index);
    for (const path of paths) assert.equal((await fetchLocal(agent, 'clinic.test', path)).status, 200);
  }
  await assert.rejects(fetchLocal(agents[2]), error => error.code === 'DEPTH_ZERO_SELF_SIGNED_CERT');
  await assert.rejects(fetchLocal(agents[0], 'wrong-clinic.test'), error => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID');
  process.stdout.write(JSON.stringify({ simulatedClients: 2, localAssetsPerClient: paths.length,
    strictTls: true, unknownCertificateRejected: true, wrongHostnameRejected: true,
    externalRequests: 0, physicalDevicesTested: 0, certificateFilesCreated: 0 }) + '\n');
} finally {
  for (const agent of agents) agent.destroy();
  await new Promise(resolve => server.close(resolve));
}
'@ | node --input-type=module -
  if ($LASTEXITCODE -ne 0) { throw 'In-memory TLS topology experiment failed.' }
}
} finally {
  $env:EOPD_DESIGN_TEST_CERT = $oldCertificate
  $env:EOPD_DESIGN_TEST_KEY = $oldKey
  $certificate.Dispose()
  $certificateKey.Dispose()
}
