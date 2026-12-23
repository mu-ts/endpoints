import { HttpAction } from '../model/HttpAction';
import { registerEndpoint } from './registerEndpoint';

/**
 *
 * @param path definition for this GET action mapping. This would include the path names ie, /pathy/{id}
 * @param validation
 * @param deserialize
 * @param serialize
 * @returns
 */
export function patch(path: string, validation?: object, deserialize?: object, serialize?: object) {
  return registerEndpoint(HttpAction.PATCH, path, { validation, deserialize, serialize });
}
