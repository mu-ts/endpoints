import { type Logger, MUTS } from '@mu-ts/logger';

import { ObjectFactory } from '../../objects/model/ObjectFactory';
import { HttpSerializer } from '../../serializers/model/HttpSerializer';
import { SerializerService } from '../../serializers/service/SerializerService';
import { ValidationService } from '../../validation/service/ValidationService';
import { HttpEndpointFunction } from '../model/HttpEndpointFunction';
import { HttpRequest } from '../model/HttpRequest';
import { HttpResponse } from '../model/HttpResponse';
import { HttpRoute } from '../model/HttpRoute';
import { LambdaContext } from '../model/LambdaContext';
import { EventNormalizeError, EventNormalizer } from './EventNormalizer';
import { Headers } from './Headers';

const logger: Logger = MUTS.logger('mu-ts.endpoints.Router');

export class Router {
  private static _routes: Record<string, HttpRoute> = {};

  constructor(
    private readonly serializerService: SerializerService,
    private readonly objectFactory: ObjectFactory,
    private readonly validationService?: ValidationService,
  ) {}

  public static routes(): Record<string, HttpRoute> {
    return Router._routes;
  }

  public static register(route: HttpRoute): void {
    Router._routes[`${route.path}:${route.action}`] = route;
  }

  public static resetForTests(): void {
    Router._routes = {};
  }

  /**
   * Every exit path, including a malformed event, returns an HttpResponse with Headers.get() defaults
   * merged under the response headers. Nothing here throws back to Lambda.
   *
   * @param event from API Gateway (REST v1 or HTTP API v2 payload).
   * @param context see https://docs.aws.amazon.com/lambda/latest/dg/nodejs-context.html
   */
  public async handle(event: unknown, context: LambdaContext): Promise<HttpResponse> {
    let request: HttpRequest<string | object> | undefined;
    let route: HttpRoute | undefined;
    let response: HttpResponse;
    try {
      request = EventNormalizer.normalize(event);
      route = Router.routes()[`${request.resource}:${request.action}`] ?? Router.routes()[`${request.resource}:ANY`];
      response = route ? await this.invoke(route, request, context) : Router.notImplemented(request, context);
    } catch (error) {
      response = Router.failure(error, request !== undefined);
    }
    try {
      return this.finalize(response, request, route);
    } catch (error) {
      const failed: HttpResponse = Router.failure(error, true);
      return { ...failed, body: JSON.stringify(failed.body), headers: Headers.get({ 'Content-Type': 'application/json' }) };
    }
  }

  private async invoke(route: HttpRoute, request: HttpRequest<string | object>, context: LambdaContext): Promise<HttpResponse> {
    if (typeof request.body === 'string') {
      const requestSerializer: HttpSerializer | undefined = this.serializerService.forRequest(request as HttpRequest<string>);
      try {
        if (requestSerializer?.request) request.body = requestSerializer.request(request.body, route.deserialize);
      } catch (error) {
        // Invalid route deserialize schemas are a server misconfiguration (500 via failure()), not a client 400.
        if (error instanceof Error && error.message.includes('schema is invalid')) throw error;
        // Do not log the SyntaxError: Node JSON.parse messages quote request body text.
        logger.warn('Unable to deserialize request body.', { reason: 'malformed-body' });
        return { body: { message: 'Malformed request body.' }, statusCode: 400 };
      }
    }

    if (route.validation && this.validationService) {
      const invalid: HttpResponse | undefined = this.validationService.validate(request as HttpRequest<object>, route.validation);
      if (invalid) return invalid;
    }

    /**
     * Resolve by constructor identity (not `.name`), then call the method on that instance so
     * later decorators (`@cors` above `@get`) and factory overrides apply. Identity stays
     * constructor-keyed; shared `.name` cannot select another class's instance.
     */
    const instance = this.objectFactory.resolve(route.clazz) as Record<string, HttpEndpointFunction>;
    const response: HttpResponse = await instance[route.functionName](request, context);
    response._valid = true;
    return response;
  }

  private finalize(response: HttpResponse, request: HttpRequest<unknown> | undefined, route: HttpRoute | undefined): HttpResponse {
    const schema: object | undefined = response._valid ? route?.serialize : undefined;
    delete response._valid;

    this.serializerService.serializeResponse(response, request, schema);

    response.headers = Headers.get(response.headers);
    return response;
  }

  private static notImplemented(request: HttpRequest<unknown>, context: LambdaContext): HttpResponse {
    const message: string = `The path or action is not implemented "${request.resource}:${request.action}".`;
    logger.debug('No route matched.', { resource: request.resource, action: request.action });
    return {
      body: { message, awsRequestId: context?.awsRequestId },
      statusCode: 501,
      statusDescription: message,
    };
  }

  private static failure(error: unknown, normalized: boolean): HttpResponse {
    if (!normalized) {
      const malformed: boolean = error instanceof EventNormalizeError;
      logger.warn('Unable to normalize event.', error);
      return {
        body: { message: malformed ? 'Malformed request event.' : 'Unable to read request event.' },
        statusCode: malformed ? 400 : 502,
      };
    }
    // SyntaxError messages from JSON.parse can quote request body text; never put them in logs.
    if (error instanceof SyntaxError) {
      logger.error('HttpEndpointFunction implementation threw an exception.', { reason: 'syntax-error' });
    } else {
      logger.error('HttpEndpointFunction implementation threw an exception.', error);
    }
    if (error instanceof Error && error.message.includes('schema is invalid')) {
      return {
        body: { message: 'Validation schema for this route is invalid. Check your schema using a JSON schema validator.' },
        statusCode: 500,
      };
    }
    return { body: { message: 'Unhandled error encountered.' }, statusCode: 500 };
  }
}
