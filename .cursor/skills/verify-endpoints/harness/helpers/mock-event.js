'use strict';

/**
 * Build a minimal API Gateway proxy event for EndpointRouter.handle.
 * resource must match the registered route resource (pathPrefix + path).
 */
function mockEvent(overrides) {
  const base = {
    body: null,
    headers: { 'Content-Type': 'application/json' },
    multiValueHeaders: {},
    httpMethod: 'GET',
    isBase64Encoded: false,
    multiValueQueryStringParameters: null,
    path: '/v1/users',
    pathParameters: null,
    queryStringParameters: null,
    requestContext: {
      accountId: '123',
      apiId: 'api',
      authorizer: null,
      httpMethod: 'GET',
      identity: {
        accessKey: null,
        accountId: null,
        apiKey: null,
        apiKeyId: null,
        caller: null,
        clientCert: null,
        cognitoAuthenticationProvider: null,
        cognitoAuthenticationType: null,
        cognitoIdentityId: null,
        cognitoIdentityPoolId: null,
        principalOrgId: null,
        sourceIp: '127.0.0.1',
        user: null,
        userAgent: 'endpoints-verify',
        userArn: null,
      },
      path: '/v1/users',
      protocol: 'HTTP/1.1',
      requestId: 'verify-request-1',
      requestTimeEpoch: Date.now(),
      resourceId: 'res',
      resourcePath: '/v1/users',
      stage: 'test',
    },
    resource: '/v1/users',
    stageVariables: null,
  };
  return Object.assign(base, overrides, {
    requestContext: Object.assign({}, base.requestContext, (overrides && overrides.requestContext) || {}),
  });
}

function mockContext() {
  return {
    awsRequestId: 'verify-aws-1',
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'endpoints-verify',
    functionVersion: '1',
    invokedFunctionArn: 'arn:aws:lambda:local:0:function:endpoints-verify',
    memoryLimitInMB: '128',
    logGroupName: '/aws/lambda/endpoints-verify',
    logStreamName: 'stream',
    getRemainingTimeInMillis: () => 30000,
    done() {},
    fail() {},
    succeed() {},
  };
}

module.exports = { mockEvent, mockContext };
