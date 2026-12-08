import 'reflect-metadata';
import { HTTPSerializer } from './interfaces';
import { HTTPBody } from './model';

const typeRedaction: Map<string, string[]> = new Map();
const redactionExceptions: Map<string, string> = new Map();
const redactionAdjustments: Map<string, {[role: string]: (target: any) => any}> = new Map();

/**
 * Used to ensure that values in a model are removed from the response
 * when it is being serialized.
 */
export function redacted(exceptions?: string, adjustments?: {[role: string]: (target: any) => any}) {
  return (target: any, propertyToRedact: string) => {
    const name = target.constructor.name.toLowerCase();

    const redactedKeys = typeRedaction.get(name) || [];
    redactedKeys.push(propertyToRedact);
    typeRedaction.set(name, redactedKeys);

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

  /**
   * Redaction is applied to the body and to every object and array value
   * nested inside it. At each object, the redacted names of every passed type
   * and of every class in that object's prototype chain are removed.
   */
  public serializeResponse<T>(responseBody: HTTPBody, type: string | T | T[], scopes?: string, role?: string): string {
    const typeNames: string[] = this.getTypeNames(type);
    const ancestors: Set<unknown> = new Set();
    const toSerialize: HTTPBody = Array.isArray(responseBody)
      ? responseBody.map(aObj => this.redact(aObj, typeNames, scopes, role, ancestors))
      : this.redact(responseBody, typeNames, scopes, role, ancestors);
    return JSON.stringify(toSerialize);
  }

  private getTypeNames<T>(type: string | T | T[]): string[] {
    if (!type) return [];
    const types: unknown[] = Array.isArray(type) ? this.flatDeep(type, Infinity) : [type];
    return types.filter(Boolean).reduce<string[]>((names: string[], ty: unknown) => {
      switch (typeof ty) {
        case 'string':
          return names.concat(ty.toLowerCase());
        case 'function':
          return names.concat(JSONRedactingSerializer.getPrototypeNames((ty as Function).prototype));
        default:
          return names.concat(JSONRedactingSerializer.getPrototypeNames(Object.getPrototypeOf(ty)));
      }
    }, []);
  }

  /**
   * Names of every class in the prototype chain, so redactions declared on a
   * base class also apply to instances of its subclasses.
   */
  private static getPrototypeNames(prototype: unknown): string[] {
    const names: string[] = [];
    let current: any = prototype;
    while (current && current !== Object.prototype) {
      const ctor: unknown = Object.prototype.hasOwnProperty.call(current, 'constructor') ? current.constructor : undefined;
      if (typeof ctor === 'function' && ctor.name) names.push(ctor.name.toLowerCase());
      current = Object.getPrototypeOf(current);
    }
    return names;
  }

  private redact(toSerialize: HTTPBody, typeNames: string[], scopes?: string, role?: string, ancestors: Set<unknown> = new Set()): HTTPBody {
    if (typeof toSerialize !== 'object' || !toSerialize) return toSerialize;
    if (ancestors.has(toSerialize)) throw new TypeError('Converting circular structure to JSON');

    const finalRedactedKeys: string[] = typeNames
        .concat(JSONRedactingSerializer.getPrototypeNames(Object.getPrototypeOf(toSerialize)))
        .reduce((keys: string[], name: string) => keys.concat(typeRedaction.get(name) || []), []);

    const scopesArray: string[] = scopes?.split(' ');
    ancestors.add(toSerialize);
    try {
      return Object.keys(toSerialize).reduce((newObject: HTTPBody, key: string) => {
        const exceptArray: string[] = redactionExceptions.get(key)?.split(' ');
        const hasException: boolean = exceptArray?.some(except => scopesArray?.includes(except) || role === except) || false;
        const shouldInclude: boolean = !finalRedactedKeys.includes(key) || hasException;
        if (shouldInclude) {
          const value: unknown = redactionAdjustments.get(key)?.[role]
            ? redactionAdjustments.get(key)[role](toSerialize[key])
            : toSerialize[key];
          newObject[key] = this.redactValue(value, key, typeNames, scopes, role, ancestors);
        }
        return newObject;
      }, {});
    } finally {
      ancestors.delete(toSerialize);
    }
  }

  /**
   * Produces a value that JSON.stringify can write without exposing redacted
   * names. A toJSON() result is redacted with the names of the object that
   * produced it, since JSON.stringify would otherwise write it unchanged.
   */
  private redactValue(value: unknown, key: string, typeNames: string[], scopes?: string, role?: string, ancestors: Set<unknown> = new Set()): unknown {
    let toSerialize: any = value;
    let names: string[] = typeNames;
    const valueType: string = typeof value;
    if (value && (valueType === 'object' || valueType === 'function' || valueType === 'bigint') && typeof (value as any).toJSON === 'function') {
      names = typeNames.concat(JSONRedactingSerializer.getPrototypeNames(Object.getPrototypeOf(value)));
      toSerialize = (value as any).toJSON(key);
    }

    if (typeof toSerialize !== 'object' || !toSerialize) return toSerialize;
    if (toSerialize instanceof String || toSerialize instanceof Number || toSerialize instanceof Boolean) return toSerialize.valueOf();

    if (Array.isArray(toSerialize)) {
      if (ancestors.has(toSerialize)) throw new TypeError('Converting circular structure to JSON');
      ancestors.add(toSerialize);
      try {
        return toSerialize.map((element: unknown, index: number) => this.redactValue(element, String(index), names, scopes, role, ancestors));
      } finally {
        ancestors.delete(toSerialize);
      }
    }

    return this.redact(toSerialize, names, scopes, role, ancestors);
  }

  private flatDeep(arr: any, d = 1): any[] {
    return d > 0 ? arr.reduce((acc: string | any[], val: any) => acc.concat(Array.isArray(val) ? this.flatDeep(val, d - 1) : val), [])
        : arr.slice();
  }
}
