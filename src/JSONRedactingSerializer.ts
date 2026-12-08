import 'reflect-metadata';
import { HTTPSerializer } from './interfaces';
import { HTTPBody } from './model';

interface Redaction {
  exceptions: string[];
  adjustments?: {[role: string]: (target: any) => any};
}

/**
 * Model name -> property name -> every @redacted registration for that pair.
 * Exceptions and adjustments only ever apply to the model that declared them.
 */
const typeRedaction: Map<string, Map<string, Redaction[]>> = new Map();

/**
 * Used to ensure that values in a model are removed from the response
 * when it is being serialized.
 */
export function redacted(exceptions?: string, adjustments?: {[role: string]: (target: any) => any}) {
  return (target: any, propertyToRedact: string) => {
    const name = target.constructor.name.toLowerCase();

    const properties: Map<string, Redaction[]> = typeRedaction.get(name) || new Map();
    const redactions: Redaction[] = properties.get(propertyToRedact) || [];
    redactions.push({
      exceptions: (exceptions || '').split(' ').filter(Boolean),
      adjustments,
    });
    properties.set(propertyToRedact, redactions);
    typeRedaction.set(name, properties);
  };
}

/**
 * Default serializer that will respect the @redact decorator
 * and eliminate the attributes from the string returned.
 */
export class JSONRedactingSerializer implements HTTPSerializer {
  constructor() {}

  public deserializeBody(contentTypes: string | undefined, eventBody: string | undefined): HTTPBody | undefined {
    if (!eventBody?.trim()) return undefined;
    const contentType: string = contentTypes?.split(';').shift(); // get first
    switch (contentType) {
      case 'application/x-www-form-urlencoded':
        return eventBody.split('&')
            .reduce((accumulator: any, kvp: string) => {
              const [key, value] = kvp.split('=');
              accumulator[key] = decodeURIComponent(value);
              return accumulator;
            }, {});
      case 'application/json':
        return JSON.parse(eventBody);
      default:
        return undefined;
    }
  }

  public serializeResponse<T>(responseBody: HTTPBody, type: string | T | T[], scopes?: string, role?: string): string {
    const toSerialize: HTTPBody = Array.isArray(responseBody)
      ? responseBody.map(aObj => this.redact(aObj, type, scopes, role))
      : this.redact(responseBody, type, scopes, role);
    return JSON.stringify(toSerialize);
  }

  private static getName(type: unknown) {
    switch (typeof type) {
      case 'string':
        return type.toLowerCase();
      case 'function':
        return `${(type as any).name.toLowerCase()}`;
      case 'object':
      default:
        return `${(type as any).constructor.name.toLowerCase()}`;
    }
  }

  private redact<T>(toSerialize: HTTPBody, type: string | T | T[], scopes?: string, role?: string): HTTPBody {
    if (!type || typeof toSerialize === "string") return toSerialize;

    const modelProperties: Map<string, Redaction[]>[] = (Array.isArray(type) ? this.flatDeep(type, Infinity) : [type])
        .map((ty: T) => typeRedaction.get(JSONRedactingSerializer.getName(ty)))
        .filter(Boolean);

    const scopesArray: string[] = scopes?.split(' ').filter(Boolean) || [];
    return Object.keys(toSerialize).reduce((newObject: HTTPBody, key: string) => {
      const redactions: Redaction[] = modelProperties.reduce(
          (accumulator: Redaction[], properties: Map<string, Redaction[]>) => accumulator.concat(properties.get(key) || []),
          []);

      if (redactions.length === 0) {
        newObject[key] = toSerialize[key];
        return newObject;
      }

      const hasException: boolean = redactions.every((redaction: Redaction) =>
          redaction.exceptions.some((except: string) => scopesArray.includes(except) || role === except));
      if (!hasException) return newObject;

      // Apply every matching role adjustment. The first rewrite must not skip a later mask.
      newObject[key] = redactions.reduce((current: any, redaction: Redaction) => {
        if (!role || !redaction.adjustments || !Object.prototype.hasOwnProperty.call(redaction.adjustments, role)) {
          return current;
        }
        return redaction.adjustments[role](current);
      }, toSerialize[key]);
      return newObject;
    }, {});
  }

  private flatDeep(arr: any, d = 1) {
    return d > 0 ? arr.reduce((acc: string | any[], val: any) => acc.concat(Array.isArray(val) ? this.flatDeep(val, d - 1) : val), [])
        : arr.slice();
  };
}
