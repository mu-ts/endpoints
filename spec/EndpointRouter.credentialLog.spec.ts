import { expect } from 'chai';
import { spawnSync } from 'child_process';
import 'mocha';
import * as path from 'path';
import { APIGatewayProxyEvent } from 'aws-lambda';
import { EndpointRouter, HTTPAPIGatewayProxyResult } from '../src';
import { EndpointRoutes } from '../src/EndpointRoutes';
import { EndpointRoute } from '../src/interfaces/EndpointRoute';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockContext } from './mocks/MockContext';

/**
 * Obvious stand-ins for caller credentials. These are not real secrets.
 * The assertions require them to stay out of the process log at info.
 */
const AUTHORIZATION = 'Bearer PLACEHOLDER_AUTHORIZATION';
const AUTHORIZATION_LOWER = 'Bearer PLACEHOLDER_AUTHORIZATION_LOWER';
const COOKIE = 'PLACEHOLDER_COOKIE';
const COOKIE_LOWER = 'PLACEHOLDER_COOKIE_LOWER';
const QUERY_TOKEN = 'PLACEHOLDER_QUERY_TOKEN';
const BODY_TOKEN = 'PLACEHOLDER_BODY_TOKEN';
const BODY_PASSWORD = 'PLACEHOLDER_BODY_PASSWORD';
const REFRESH = 'PLACEHOLDER_REFRESH';
const FORM_TOKEN = 'PLACEHOLDER_FORM_TOKEN';
const FORM_PASSWORD = 'PLACEHOLDER_FORM_PASSWORD';
const AUTHORIZER_TOKEN = 'PLACEHOLDER_AUTHORIZER_TOKEN';
const ACCESS_KEY = 'PLACEHOLDER_ACCESS_KEY';
const RESPONSE_SESSION = 'PLACEHOLDER_RESPONSE_SESSION';
const RESPONSE_PASSWORD = 'PLACEHOLDER_RESPONSE_PASSWORD';
const SET_COOKIE = 'PLACEHOLDER_SET_COOKIE';
const RESPONSE_AUTHORIZATION = 'Bearer PLACEHOLDER_RESPONSE_AUTHORIZATION';
const RAW_RESPONSE = 'PLACEHOLDER_RAW_RESPONSE';
const RAW_SET_COOKIE = 'PLACEHOLDER_RAW_SET_COOKIE';

const REQUEST_MARKERS: string[] = [
  'PLACEHOLDER_AUTHORIZATION',
  'PLACEHOLDER_AUTHORIZATION_LOWER',
  'PLACEHOLDER_COOKIE',
  'PLACEHOLDER_COOKIE_LOWER',
  'PLACEHOLDER_QUERY_TOKEN',
  'PLACEHOLDER_BODY_TOKEN',
  'PLACEHOLDER_BODY_PASSWORD',
  'PLACEHOLDER_REFRESH',
  'PLACEHOLDER_FORM_TOKEN',
  'PLACEHOLDER_FORM_PASSWORD',
  'PLACEHOLDER_AUTHORIZER_TOKEN',
  'PLACEHOLDER_ACCESS_KEY',
];

const RESPONSE_MARKERS: string[] = [
  'PLACEHOLDER_RESPONSE_SESSION',
  'PLACEHOLDER_RESPONSE_PASSWORD',
  'PLACEHOLDER_SET_COOKIE',
  'PLACEHOLDER_RESPONSE_AUTHORIZATION',
  'PLACEHOLDER_RAW_RESPONSE',
  'PLACEHOLDER_RAW_SET_COOKIE',
];

function captureConsole(run: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const methods: Array<'log' | 'info' | 'debug' | 'warn' | 'error'> = ['log', 'info', 'debug', 'warn', 'error'];
  const originals: Array<(...args: unknown[]) => void> = methods.map((method) => console[method].bind(console));

  methods.forEach((method) => {
    console[method] = (...args: unknown[]) => {
      lines.push(args.map((arg) => String(arg)).join(' '));
    };
  });

  return Promise.resolve()
    .then(run)
    .finally(() => {
      methods.forEach((method, index) => {
        console[method] = originals[index];
      });
    })
    .then(() => lines.join('\n'));
}

function requestEvent(resource: string): MockAPIGatewayEvent {
  const event: MockAPIGatewayEvent = new MockAPIGatewayEvent();
  event.httpMethod = 'POST';
  event.path = resource;
  event.resource = resource;
  event.isBase64Encoded = false;
  event.headers = {
    'Content-Type': 'application/json',
    Authorization: AUTHORIZATION,
    Cookie: COOKIE,
    authorization: AUTHORIZATION_LOWER,
    cookie: COOKIE_LOWER,
  };
  event.queryStringParameters = {
    access_token: QUERY_TOKEN,
  };
  event.body = JSON.stringify({
    token: BODY_TOKEN,
    password: BODY_PASSWORD,
    nested: { refreshToken: REFRESH },
  });
  event.requestContext.requestId = 'req-credential-log';
  event.requestContext.authorizer = { token: AUTHORIZER_TOKEN };
  event.requestContext.identity = {
    accessKey: ACCESS_KEY,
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
    sourceIp: '203.0.113.5',
    user: null,
    userAgent: null,
    userArn: null,
  };
  return event;
}

function formEvent(resource: string): MockAPIGatewayEvent {
  const event: MockAPIGatewayEvent = requestEvent(resource);
  event.headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Authorization: AUTHORIZATION,
    Cookie: COOKIE,
  };
  event.body = `token=${FORM_TOKEN}&password=${FORM_PASSWORD}`;
  return event;
}

function registerRoute(resource: string, action: string, endpoint: EndpointRoute['endpoint']): void {
  const route: EndpointRoute = {
    resource,
    action,
    endpoint,
    priority: 0,
    descriptor: { value: endpoint },
  };
  EndpointRoutes.getRoutes().push(route);
}

function expectMarkersAbsent(logs: string, markers: string[]): void {
  markers.forEach((marker) => {
    expect(logs, marker).to.not.include(marker);
  });
}

async function logsFor(event: APIGatewayProxyEvent): Promise<string> {
  EndpointRouter.setLogLevel('info');
  return captureConsole(() => EndpointRouter.handle(event, new MockContext()));
}

if (process.env.CREDENTIAL_LOG_CHILD === '1') {
  const jsonResource = '/credential-log/child-json';
  const rawResource = '/credential-log/child-raw';
  registerRoute(jsonResource, 'POST', () => Promise.resolve(
    HTTPAPIGatewayProxyResult.setBody({ session: RESPONSE_SESSION, password: RESPONSE_PASSWORD })
      .addHeader('Set-Cookie', SET_COOKIE)
      .addHeader('Authorization', RESPONSE_AUTHORIZATION),
  ));
  registerRoute(rawResource, 'POST', () => Promise.resolve(
    HTTPAPIGatewayProxyResult.setBody(RAW_RESPONSE).addHeader('Set-Cookie', RAW_SET_COOKIE),
  ));

  captureConsole(async () => {
    await EndpointRouter.handle(requestEvent(jsonResource), new MockContext());
    await EndpointRouter.handle(formEvent('/credential-log/child-form'), new MockContext());
    await EndpointRouter.handle(requestEvent(rawResource), new MockContext());
  })
    .then((logs) => {
      const leaked: string[] = REQUEST_MARKERS.concat(RESPONSE_MARKERS).filter((marker) => logs.includes(marker));
      if (leaked.length === 0) {
        process.stdout.write('CLEAN\n');
      } else {
        process.stdout.write(`LEAKED ${leaked.join(' ')}\n`);
      }
      process.exit(0);
    })
    .catch((error: unknown) => {
      process.stderr.write(`${error}\n`);
      process.exit(2);
    });
} else {
  describe('EndpointRouter credential logging', () => {
    it('does not write caller credentials from a routed request when log level is the shipped default', () => {
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.LOG_LEVEL;
      env.CREDENTIAL_LOG_CHILD = '1';

      const result = spawnSync(process.execPath, ['-r', 'ts-node/register', __filename], {
        cwd: path.resolve(__dirname, '..'),
        env,
        encoding: 'utf8',
      });

      expect(result.status, result.stderr).to.equal(0);
      expect(result.stdout, result.stdout).to.include('CLEAN');
      expect(result.stdout).to.not.include('LEAKED');
    });

    it('does not write Authorization or Cookie headers to the info log', async () => {
      const logs: string = await logsFor(requestEvent('/credential-log/headers'));
      expectMarkersAbsent(logs, [
        'PLACEHOLDER_AUTHORIZATION',
        'PLACEHOLDER_AUTHORIZATION_LOWER',
        'PLACEHOLDER_COOKIE',
        'PLACEHOLDER_COOKIE_LOWER',
      ]);
    });

    it('does not write query credential parameters to the info log', async () => {
      const logs: string = await logsFor(requestEvent('/credential-log/query'));
      expectMarkersAbsent(logs, ['PLACEHOLDER_QUERY_TOKEN']);
    });

    it('does not write JSON body credential fields to the info log', async () => {
      const logs: string = await logsFor(requestEvent('/credential-log/json-body'));
      expectMarkersAbsent(logs, ['PLACEHOLDER_BODY_TOKEN', 'PLACEHOLDER_BODY_PASSWORD', 'PLACEHOLDER_REFRESH']);
    });

    it('does not write form body credential fields to the info log', async () => {
      const logs: string = await logsFor(formEvent('/credential-log/form-body'));
      expectMarkersAbsent(logs, [
        'PLACEHOLDER_FORM_TOKEN',
        'PLACEHOLDER_FORM_PASSWORD',
        'PLACEHOLDER_AUTHORIZATION',
        'PLACEHOLDER_COOKIE',
      ]);
    });

    it('does not write authorizer or request-context credentials to the info log', async () => {
      const logs: string = await logsFor(requestEvent('/credential-log/context'));
      expectMarkersAbsent(logs, ['PLACEHOLDER_AUTHORIZER_TOKEN', 'PLACEHOLDER_ACCESS_KEY']);
    });

    it('does not write response cookies, authorization, or body credentials to the info log', async () => {
      const resource = '/credential-log/response';
      registerRoute(resource, 'POST', () => Promise.resolve(
        HTTPAPIGatewayProxyResult.setBody({ session: RESPONSE_SESSION, password: RESPONSE_PASSWORD })
          .addHeader('Set-Cookie', SET_COOKIE)
          .addHeader('Authorization', RESPONSE_AUTHORIZATION),
      ));

      const logs: string = await logsFor(requestEvent(resource));
      expectMarkersAbsent(logs, REQUEST_MARKERS.concat([
        'PLACEHOLDER_RESPONSE_SESSION',
        'PLACEHOLDER_RESPONSE_PASSWORD',
        'PLACEHOLDER_SET_COOKIE',
        'PLACEHOLDER_RESPONSE_AUTHORIZATION',
      ]));
    });

    it('does not write a non-JSON response body or its Set-Cookie header to the info log', async () => {
      const resource = '/credential-log/raw-response';
      registerRoute(resource, 'POST', () => Promise.resolve(
        HTTPAPIGatewayProxyResult.setBody(RAW_RESPONSE).addHeader('Set-Cookie', RAW_SET_COOKIE),
      ));

      const logs: string = await logsFor(requestEvent(resource));
      expectMarkersAbsent(logs, REQUEST_MARKERS.concat([
        'PLACEHOLDER_RAW_RESPONSE',
        'PLACEHOLDER_RAW_SET_COOKIE',
      ]));
    });
  });
}
