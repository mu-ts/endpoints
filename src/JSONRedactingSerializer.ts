import 'reflect-metadata';
import { HTTPSerializer } from './interfaces';
import { HTTPBody } from './model';

const typeRedaction: Map<string, string[]> = new Map();
// Anonymous classes and mixins all have constructor.name === "", so a shared name would leak fields between them.
const anonymousTypeRedaction: WeakMap<Function, string[]> = new WeakMap();
const redactionExceptions: Map<string, string> = new Map();
const redactionAdjustments: Map<string, {[role: string]: (target: any) => any}> = new Map();

/**
 * Used to ensure that values in a model are removed from the response
 * when it is being serialized.
 */
export function redacted(exceptions?: string, adjustments?: {[role: string]: (target: any) => any}) {
  return (target: any, propertyToRedact: string) => {
    const constructor: Function = target.constructor;
    const name: string = constructor.name.toLowerCase();

    if (name) {
      const redactedKeys: string[] = typeRedaction.get(name) || [];
      redactedKeys.push(propertyToRedact);
      typeRedaction.set(name, redactedKeys);
    } else {
      const redactedKeys: string[] = anonymousTypeRedaction.get(constructor) || [];
      redactedKeys.push(propertyToRedact);
      anonymousTypeRedaction.set(constructor, redactedKeys);
    }

    if (exceptions) redactionExceptions.set(propertyToRedact, exceptions);
    if (adjustments) redactionAdjustments.set(propertyToRedact, adjustments);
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

  /**
   * Constructors for `type` and every class it extends. `@redacted` registers
   * against `prototype.constructor`, so inherited fields live on this chain.
   */
  private static constructorsOf(type: unknown): any[] {
    if (typeof type === 'string' || type === null || type === undefined) return [];

    const constructors: any[] = [typeof type === 'function' ? type : (type as any).constructor];
    let prototype: any = typeof type === 'function' ? type.prototype : Object.getPrototypeOf(type);
    while (prototype !== null && prototype !== undefined) {
      constructors.push(prototype.constructor);
      prototype = Object.getPrototypeOf(prototype);
    }
    return constructors;
  }

  /**
   * Names of the class described by `type` and of every class it extends, so
   * that fields marked @redacted on a superclass are honored for subclasses.
   * Empty names are omitted: every anonymous class shares `name === ""` and
   * those fields are resolved by constructor identity instead.
   */
  private static getNames(type: unknown): string[] {
    if (typeof type === 'string') return [type.toLowerCase()];
    return JSONRedactingSerializer.constructorsOf(type)
      .filter((constructor: any) => typeof constructor?.name === 'string' && constructor.name.length > 0)
      .map((constructor: any) => constructor.name.toLowerCase());
  }

  private static getRedactedKeys<T>(toSerialize: HTTPBody, type: string | T | T[]): string[] {
    const types: unknown[] = Array.isArray(type) ? JSONRedactingSerializer.flatDeep(type, Infinity) : [type];
    types.push(toSerialize);

    const present: unknown[] = types.filter((ty: unknown) => ty !== null && ty !== undefined);
    const namedKeys: string[] = present
      .map((ty: unknown) => JSONRedactingSerializer.getNames(ty))
      .flat()
      .map((name: string) => typeRedaction.get(name))
      .flat()
      .filter(Boolean);
    const anonymousKeys: string[] = present
      .map((ty: unknown) => JSONRedactingSerializer.constructorsOf(ty))
      .flat()
      .filter((constructor: any) => typeof constructor === 'function' && constructor.name === '')
      .map((constructor: Function) => anonymousTypeRedaction.get(constructor))
      .flat()
      .filter(Boolean);

    return namedKeys.concat(anonymousKeys);
  }

  private redact<T>(toSerialize: HTTPBody, type: string | T | T[], scopes?: string, role?: string): HTTPBody {
    if (typeof toSerialize === 'string' || toSerialize === null || toSerialize === undefined) return toSerialize;

    const finalRedactedKeys: string[] = JSONRedactingSerializer.getRedactedKeys(toSerialize, type);
    if (!type && finalRedactedKeys.length === 0) return toSerialize;

    const scopesArray: string[] = scopes?.split(' ');
    return Object.keys(toSerialize).reduce((newObject: HTTPBody, key: string) => {
      const exceptArray: string[] = redactionExceptions.get(key)?.split(' ');
      const hasException: boolean = exceptArray?.some(except => scopesArray?.includes(except) || role === except) || false;
      const shouldInclude: boolean = !finalRedactedKeys?.includes(key) || hasException;
      if (shouldInclude) {
        if (redactionAdjustments.get(key)?.[role]) {
          newObject[key] = redactionAdjustments.get(key)[role](toSerialize[key]);
        } else {
          newObject[key] = toSerialize[key];
        }
      }
      return newObject;
    }, {});
  }

  private static flatDeep(arr: any, d = 1): any[] {
    return d > 0 ? arr.reduce((acc: string | any[], val: any) => acc.concat(Array.isArray(val) ? JSONRedactingSerializer.flatDeep(val, d - 1) : val), [])
        : arr.slice();
  };
}
