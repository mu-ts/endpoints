import { HttpResponse } from '../../endpoints/model/HttpResponse';
import { HttpCORS } from '../model/HttpCORS';
import { CORS } from '../service/CORS';

/**
 *
 * @param path definition for this GET action mapping. This would include the path names ie, /pathy/{id}
 * @returns
 */
export function cors(options?: Partial<HttpCORS>) {
  return function (target: object, propertyKey: string, descriptor: PropertyDescriptor) {
    /**
     * Wrap the current function so that the response will have
     * headers added, or updated, with the cors configuration
     * provided or established within defaults.
     */
    const targetMethod = descriptor.value as (...args: unknown[]) => Promise<HttpResponse>;

    descriptor.value = async function (this: unknown, ...args: unknown[]) {
      const response: HttpResponse = await targetMethod.apply(this, args);
      response.headers = CORS.apply(response.headers ?? {}, options);
      return response;
    };

    return descriptor;
  };
}
