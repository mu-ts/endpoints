import { HttpAction } from '../model/HttpAction';
import { registerEndpoint } from './registerEndpoint';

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
  return registerEndpoint(HttpAction.POST, path, { validation, deserialize, serialize });
}
