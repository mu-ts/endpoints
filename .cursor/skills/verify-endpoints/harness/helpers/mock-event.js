'use strict';

/** Minimal REST API Gateway v1-shaped event for Router.handle. */
function mockEvent(overrides) {
  const base = {
    resource: '/items',
    path: '/items',
    httpMethod: 'GET',
    headers: { 'content-type': 'application/json' },
    multiValueHeaders: {},
    queryStringParameters: null,
    pathParameters: null,
    body: null,
    isBase64Encoded: false,
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: null,
      requestId: 'verify-request-1',
      stage: 'test',
    },
  };
  return Object.assign(base, overrides, {
    requestContext: Object.assign({}, base.requestContext, (overrides && overrides.requestContext) || {}),
  });
}

function mockContext() {
  return {
    awsRequestId: 'verify-aws-1',
    functionName: 'endpoints-verify',
    functionVersion: '1',
    invokedFunctionArn: 'arn:aws:lambda:local:0:function:endpoints-verify',
    memoryLimitInMB: '128',
    logGroupName: '/aws/lambda/endpoints-verify',
    logStreamName: 'stream',
  };
}

function parseBody(body) {
  if (body == null) return body;
  if (typeof body === 'object') return body;
  return JSON.parse(body);
}

module.exports = { mockEvent, mockContext, parseBody };
