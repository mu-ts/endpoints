import { expect } from 'chai';
import 'mocha';
import 'reflect-metadata';
import { EndpointRouter, HTTPAPIGatewayProxyResult } from '../src';
import { EndpointRoutes } from '../src/EndpointRoutes';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockAPIGatewayEventRequestContext } from './mocks/MockAPIGatewayEventRequestContext';
import { MockContext } from './mocks/MockContext';

const REQUEST_ID: string = 'req-info-log-9f3a';
const COOKIE_MARKER: string = 'cookie-marker-9f3a';
const HEADER_MARKER: string = 'header-marker-9f3a';
const QUERY_MARKER: string = 'query-marker-9f3a';
const BODY_MARKER: string = 'body-marker-9f3a';
const AUTHORIZER_MARKER: string = 'authorizer-marker-9f3a';
const RESPONSE_MARKER: string = 'response-marker-9f3a';
const RESPONSE_BODY: string = `{"note":"${RESPONSE_MARKER}"}`;
const RESPONSE_HEADER_MARKER: string = 'response-header-marker-9f3a';

const SENSITIVE_MARKERS: string[] = [
  COOKIE_MARKER,
  HEADER_MARKER,
  QUERY_MARKER,
  BODY_MARKER,
  AUTHORIZER_MARKER,
  RESPONSE_MARKER,
  RESPONSE_HEADER_MARKER,
];

describe('EndpointRouter info logs', () => {
  let routesBefore: number;

  before(() => {
    routesBefore = EndpointRoutes.getRoutes().length;

    class InfoLogProbe {}

    const respond = (): Promise<HTTPAPIGatewayProxyResult> => Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody(RESPONSE_BODY)
        .setStatusCode(201)
        .addHeader('X-Response-Token', RESPONSE_HEADER_MARKER),
    );

    const descriptor: PropertyDescriptor = {
      configurable: true,
      enumerable: false,
      value: respond,
      writable: true,
    };

    EndpointRoutes.register(InfoLogProbe.prototype, '/v3/messages', 'POST', respond, descriptor);
    EndpointRoutes.init(InfoLogProbe, '');
  });

  after(() => {
    EndpointRoutes.getRoutes().splice(routesBefore);
  });

  it('omits headers, cookies, query strings, bodies, and authorizer context', async () => {
    const requestContext: MockAPIGatewayEventRequestContext = new MockAPIGatewayEventRequestContext();
    requestContext.requestId = REQUEST_ID;
    requestContext.authorizer = {
      'https://authvia.com/role': 'agent',
      scope: AUTHORIZER_MARKER,
    };

    const event: MockAPIGatewayEvent = new MockAPIGatewayEvent();
    event.headers = {
      Authorization: `Bearer ${HEADER_MARKER}`,
      'Content-Type': 'application/json',
      Cookie: `session=${COOKIE_MARKER}`,
    };
    event.httpMethod = 'POST';
    event.isBase64Encoded = false;
    event.multiValueHeaders = {
      Cookie: [`session=${COOKIE_MARKER}`],
    };
    event.path = '/v3/messages';
    event.queryStringParameters = { token: QUERY_MARKER };
    event.multiValueQueryStringParameters = { token: [QUERY_MARKER] };
    event.requestContext = requestContext;
    event.resource = '/v3/messages';
    event.setBody({ note: BODY_MARKER });

    const infoCalls: unknown[][] = [];
    const logger: { info: (...params: unknown[]) => void } = (EndpointRouter as any).logger;
    const originalInfo: (...params: unknown[]) => void = logger.info.bind(logger);
    logger.info = (...params: unknown[]): void => {
      infoCalls.push(params);
      originalInfo(...params);
    };

    try {
      const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(event, new MockContext());

      expect(result.statusCode).to.equal(201);
      expect(result.body).to.equal(RESPONSE_BODY);

      expect(infoCalls.map((args: unknown[]) => args[1])).to.deep.equal([
        'request path',
        'response after serializing',
      ]);
      expect(infoCalls[0][2]).to.deep.equal({
        httpMethod: 'POST',
        requestId: REQUEST_ID,
        resource: '/v3/messages',
      });
      expect(infoCalls[1][2]).to.deep.equal({
        requestId: REQUEST_ID,
        statusCode: 201,
      });

      const logged: string = JSON.stringify(infoCalls);
      SENSITIVE_MARKERS.forEach((marker: string) => {
        expect(logged).to.not.include(marker);
      });
    } finally {
      logger.info = originalInfo;
    }
  });
});
