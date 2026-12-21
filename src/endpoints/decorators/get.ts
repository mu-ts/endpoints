import { HttpAction } from '../model/HttpAction';
import { registerEndpoint } from './registerEndpoint';

/**
 *
 * @param path definition for this GET action mapping. This would include the path names ie, /pathy/{id}
 * @param serialize
 * @returns
 */
export function get(path: string, serialize?: object) {
  return registerEndpoint(HttpAction.GET, path, { serialize });
}
