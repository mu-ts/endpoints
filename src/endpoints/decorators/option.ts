import { HttpAction } from '../model/HttpAction';
import { registerEndpoint } from './registerEndpoint';

/**
 *
 * @param path definition for this GET action mapping. This would include the path names ie, /pathy/{id}
 * @returns
 */
export function option(path: string) {
  return registerEndpoint(HttpAction.OPTIONS, path);
}
