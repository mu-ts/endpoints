import { Constructable } from '../../objects/model/Constructable';
import { HttpAction } from '../model/HttpAction';
import { HttpEndpointFunction } from '../model/HttpEndpointFunction';
import { Router } from '../services/Router';

/**
 *
 * @param path definition for this GET action mapping. This would include the path names ie, /pathy/{id}
 * @returns
 */
export function option(path: string) {
  return function (target: object, propertyKey: string, descriptor: PropertyDescriptor) {
    /**
     * De-serialize the request body into an object for the validators to use.
     */
    Router.register({
      path,
      clazz: target.constructor as Constructable<unknown>,
      action: HttpAction.OPTIONS,
      functionName: propertyKey,
      function: descriptor.value as HttpEndpointFunction,
    });

    return descriptor;
  };
}
