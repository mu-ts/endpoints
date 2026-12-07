import { RequestContext } from './RequestContext';

export interface HttpRequest<T> {
  action: string;
  resource: string;
  path: string;
  body?: T;
  headers?: Record<string, string>;
  pathParameters?: Record<string, string>;
  queryString?: Record<string, string>;
  cookies?: string[];
  /**
   * API Gateway request context after normalize. Fields are partial because
   * HTTP API (v2) and REST (v1) shapes differ, and some invokes omit context.
   * Read `domainName` (and similar) with a `typeof === 'string'` guard.
   */
  requestContext: Partial<RequestContext> & Record<string, unknown>;
  authorizer?: Record<string, string>;
}
