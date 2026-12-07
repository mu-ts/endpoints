'use strict';

/**
 * User-facing feature: JSON request body deserialization into the handler event.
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

class BodyDemo {
  echo(event) {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody({
        seenBody: event.body,
        rawBody: event.rawBody,
        contentType: event.headers.get('Content-Type'),
      }).setStatusCode(200)
    );
  }
}

const proto = BodyDemo.prototype;
const descriptor = Object.getOwnPropertyDescriptor(proto, 'echo');
EndpointRoutes.register(proto, '/echo', 'POST', descriptor.value, descriptor);
EndpointRoutes.init(BodyDemo, '/v1');

const evidence = { steps: [] };

async function main() {
  const result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'POST',
      path: '/v1/echo',
      resource: '/v1/echo',
      body: JSON.stringify({ hello: 'world', n: 3 }),
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: 'verify-body-1', authorizer: null },
    }),
    mockContext()
  );

  const body = typeof result.body === 'string' ? JSON.parse(result.body) : result.body;
  const entry = { step: 'json-deserialize', statusCode: result.statusCode, body, headers: result.headers || {} };
  evidence.steps.push(entry);

  if (entry.statusCode !== 200 || !entry.body.seenBody || entry.body.seenBody.hello !== 'world' || entry.body.seenBody.n !== 3) {
    throw new Error(`json-deserialize failed: ${JSON.stringify(entry)}`);
  }
  if (entry.body.rawBody !== '{"hello":"world","n":3}') {
    throw new Error(`rawBody mismatch: ${JSON.stringify(entry)}`);
  }

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'json-body.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'json-body.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
