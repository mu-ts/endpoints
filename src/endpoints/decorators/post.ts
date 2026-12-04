import { Constructable } from '../../objects/model/Constructable';
import { HttpAction } from '../model/HttpAction';
import { HttpEndpointFunction } from '../model/HttpEndpointFunction';
import { Router } from '../services/Router';

/**
 *
 * @param path definition for this POST action mapping. This would include the path names ie, /pathy/{id}
 * @param validation schema for validating the payload of the request body. If it is not valid the endpoint
 *        function will not be invoked.
 * @param deserialize
 * @param serialize
 * @returns
 */
export function post(path: string, validation?: object, deserialize?: object, serialize?: object) {
  return function (target: object, propertyKey: string, descriptor: PropertyDescriptor) {
    /**
     * De-serialize the request body into an object for the validators to use.
     */
    Router.register({
      functionName: propertyKey,
      function: descriptor.value as HttpEndpointFunction,
      action: HttpAction.POST,
      clazz: target.constructor as Constructable<unknown>,
      path,
      validation,
      deserialize,
      serialize,
    });

    return descriptor;
  };
}
