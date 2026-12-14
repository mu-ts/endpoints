import { HttpRequest } from '../model/HttpRequest';

type StringMap = Record<string, string>;

interface RawEvent {
  version?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  headers?: StringMap | null;
  queryStringParameters?: StringMap | null;
  pathParameters?: StringMap | null;
  requestContext?: (Record<string, unknown> & { authorizer?: StringMap; http?: { method?: string; path?: string } }) | null;
  /* v1 */
  resource?: string;
  path?: string;
  httpMethod?: string;
  /* v2 */
  routeKey?: string;
  rawPath?: string;
  cookies?: string[];
}

/**
 * Thrown when the Lambda event cannot be read as an API Gateway proxy request.
 * The Router turns it into a 400 instead of failing the invocation.
 */
export class EventNormalizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EventNormalizeError';
  }
}

/**
 * Converts the payload received by the lambda event to a common format
 * for all implementing functions to use.
 *
 * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html
 */
export class EventNormalizer {
  public static normalize(event: unknown): HttpRequest<string> {
    if (!event || typeof event !== 'object') throw new EventNormalizeError('Event is not an object.');
    const raw: RawEvent = event;
    const requestContext = raw.requestContext ?? {};
    const body: string | undefined = EventNormalizer.body(raw);
    const common = {
      body,
      headers: raw.headers ?? undefined,
      pathParameters: raw.pathParameters ?? undefined,
      queryString: raw.queryStringParameters ?? undefined,
      requestContext,
      authorizer: requestContext.authorizer,
    };

    if (raw.version === '2.0') {
      const action: string | undefined = requestContext.http?.method;
      const path: string | undefined = raw.rawPath ?? requestContext.http?.path;
      if (!action || !path) throw new EventNormalizeError('HTTP API event is missing method or path.');
      const [, routeResource] = (raw.routeKey ?? '').split(' ');
      return { ...common, action, resource: routeResource || path, path, cookies: raw.cookies };
    }

    const { httpMethod, path, resource } = raw;
    if (!httpMethod || !path) throw new EventNormalizeError('REST API event is missing httpMethod or path.');
    return { ...common, action: httpMethod, resource: resource ?? path, path };
  }

  private static body(raw: RawEvent): string | undefined {
    if (raw.body === undefined || raw.body === null) return undefined;
    return raw.isBase64Encoded ? Buffer.from(raw.body, 'base64').toString('utf-8') : raw.body;
  }
}
