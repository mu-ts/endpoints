import { Constructable } from '../../objects/model/Constructable';
import { HttpAction } from '../model/HttpAction';
import { HttpEndpointFunction } from '../model/HttpEndpointFunction';
import { Router } from '../services/Router';

/**
 *
 * @param path for all requests to get mapped to. If another action is mapped,
 *        for the path, it will be invoked instead of this 'generic' mapping.
 * @param validation
 * @param deserialize
 * @param serialize
 * @returns
 */
export function any(path: string, validation?: object, deserialize?: object, serialize?: object) {
  return function (target: object, propertyKey: string, descriptor: PropertyDescriptor) {
    /**
     * De-serialize the request body into an object for the validators to use.
     */
    Router.register({
      path,
      clazz: target.constructor as Constructable<unknown>,
      action: HttpAction.ANY,
      functionName: propertyKey,
      function: descriptor.value as HttpEndpointFunction,
      validation,
      deserialize,
      serialize,
    });

    return descriptor;
  };
}
