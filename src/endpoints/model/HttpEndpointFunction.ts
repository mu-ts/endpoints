import { HttpRequest } from './HttpRequest';
import { HttpResponse } from './HttpResponse';
import { LambdaContext } from './LambdaContext';

/**
 * Intentionally not supporting the callback pattern.
 */
export type HttpEndpointFunction = <T>(event: HttpRequest<T>, context?: LambdaContext) => Promise<HttpResponse>;
