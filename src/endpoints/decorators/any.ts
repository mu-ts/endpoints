import { HttpAction } from '../model/HttpAction';
import { registerEndpoint } from './registerEndpoint';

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
  return registerEndpoint(HttpAction.ANY, path, { validation, deserialize, serialize });
}
