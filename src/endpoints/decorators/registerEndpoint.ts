import { Constructable } from '../../objects/model/Constructable';
import { HttpAction } from '../model/HttpAction';
import { HttpEndpointFunction } from '../model/HttpEndpointFunction';
import { HttpRoute } from '../model/HttpRoute';
import { Router } from '../services/Router';

type RouteSchemas = Pick<HttpRoute, 'validation' | 'deserialize' | 'serialize'>;

/**
 * Builds a method decorator that registers one route for the given action.
 * The stored function is the descriptor value at registration time.
 */
export function registerEndpoint(action: HttpAction, path: string, schemas: RouteSchemas = {}) {
  return function (target: object, propertyKey: string, descriptor: PropertyDescriptor) {
    Router.register({
      path,
      clazz: target.constructor as Constructable<unknown>,
      action,
      functionName: propertyKey,
      function: descriptor.value as HttpEndpointFunction,
      ...schemas,
    });

    return descriptor;
  };
}
