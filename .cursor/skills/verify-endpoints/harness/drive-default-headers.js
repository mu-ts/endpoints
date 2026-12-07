'use strict';

/**
 * User-facing feature: default response headers plus X-REQUEST-ID from the decorator wrapper path.
 * This harness registers through EndpointRoutes directly (same registry @endpoint uses).
 * X-REQUEST-ID is added by the @endpoint wrapper; without that wrapper we assert defaults only,
 * then assert router still returns the handler body.
 */
const fs = require('fs');
const path = require('path');

require('reflect-metadata');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { EndpointRouter } = require(path.join(root, 'lib/EndpointRouter'));
const { EndpointRoutes } = require(path.join(root, 'lib/EndpointRoutes'));
const { HTTPAPIGatewayProxyResult } = require(path.join(root, 'lib/HTTPAPIGatewayProxyResult'));
const { mockEvent, mockContext } = require('./helpers/mock-event');

const artifactsDir = process.env.ENDPOINTS_VERIFY_ARTIFACTS_DIR;
if (!artifactsDir) {
  console.error('ENDPOINTS_VERIFY_ARTIFACTS_DIR is required');
  process.exit(2);
}
fs.mkdirSync(artifactsDir, { recursive: true });

EndpointRouter.setDefaultHeaders({
  Server: 'endpoints-verify',
  'X-Powered-By': 'mu-ts-endpoints',
  'Content-Type': 'application/json',
});

class HeaderDemo {
  ping() {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody({ pong: true }).setStatusCode(200).addHeader('X-Custom', '1')
    );
  }
}

const proto = HeaderDemo.prototype;
const descriptor = Object.getOwnPropertyDescriptor(proto, 'ping');
EndpointRoutes.register(proto, '/ping', 'GET', descriptor.value, descriptor);
EndpointRoutes.init(HeaderDemo, '/v1');

const evidence = { steps: [] };

async function main() {
  const result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'GET',
      path: '/v1/ping',
      resource: '/v1/ping',
      requestContext: { requestId: 'verify-headers-1', authorizer: null },
    }),
    mockContext()
  );

  const body = typeof result.body === 'string' ? JSON.parse(result.body) : result.body;
  const entry = { step: 'default-headers', statusCode: result.statusCode, body, headers: result.headers || {} };
  evidence.steps.push(entry);

  if (entry.statusCode !== 200 || entry.body.pong !== true) {
    throw new Error(`body failed: ${JSON.stringify(entry)}`);
  }
  if (entry.headers.Server !== 'endpoints-verify' || entry.headers['X-Powered-By'] !== 'mu-ts-endpoints') {
    throw new Error(`default headers missing: ${JSON.stringify(entry.headers)}`);
  }
  if (entry.headers['X-Custom'] !== '1') {
    throw new Error(`custom header missing: ${JSON.stringify(entry.headers)}`);
  }

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'default-headers.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'default-headers.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
