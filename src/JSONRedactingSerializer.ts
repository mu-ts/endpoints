import 'reflect-metadata';
import { HTTPSerializer } from './interfaces';
import { HTTPBody } from './model';

type RoleAdjustments = {[role: string]: (target: any) => any};

const typeRedaction: Map<string, string[]> = new Map();
const redactionExceptions: Map<string, Map<string, string>> = new Map();
const redactionAdjustments: Map<string, Map<string, RoleAdjustments>> = new Map();

/**
 * Used to ensure that values in a model are removed from the response
 * when it is being serialized.
 * Exceptions and adjustments are stored per class so a rule for one model
 * cannot reveal or rewrite another model's field of the same name.
 */
export function redacted(exceptions?: string, adjustments?: RoleAdjustments) {
  return (target: any, propertyToRedact: string) => {
    const name: string = target.constructor.name.toLowerCase();

    const redactedKeys: string[] = typeRedaction.get(name) || [];
    redactedKeys.push(propertyToRedact);
    typeRedaction.set(name, redactedKeys);

    if (exceptions) {
      const exceptionsForType: Map<string, string> = redactionExceptions.get(name) || new Map();
      exceptionsForType.set(propertyToRedact, exceptions);
      redactionExceptions.set(name, exceptionsForType);
    }
    if (adjustments) {
      const adjustmentsForType: Map<string, RoleAdjustments> = redactionAdjustments.get(name) || new Map();
      adjustmentsForType.set(propertyToRedact, adjustments);
      redactionAdjustments.set(name, adjustmentsForType);
    }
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
    return JSON.stringify(this.redactValue(responseBody, '', typeNames, scopes, role, ancestors, true, []));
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

  private redact(
    toSerialize: HTTPBody,
    typeNames: string[],
    scopes?: string,
    role?: string,
    ancestors: Set<unknown> = new Set(),
    applyCallerRules: boolean = false,
    localTypeNames: string[] = [],
  ): HTTPBody {
    if (typeof toSerialize !== 'object' || !toSerialize) return toSerialize;
    if (ancestors.has(toSerialize)) throw new TypeError('Converting circular structure to JSON');

    const prototypeNames: string[] = JSONRedactingSerializer.getPrototypeNames(Object.getPrototypeOf(toSerialize));
    const applicableNames: string[] = JSONRedactingSerializer.unique(typeNames.concat(prototypeNames));
    const scopesArray: string[] = scopes?.split(' ');
    ancestors.add(toSerialize);
    try {
      return Object.keys(toSerialize).reduce((newObject: HTTPBody, key: string) => {
        const declaredBy: string[] = applicableNames.filter((name: string) => (typeRedaction.get(name) || []).includes(key));
        const hasException: boolean = declaredBy.length > 0 && declaredBy.every((name: string) => {
          const exceptArray: string[] = redactionExceptions.get(name)?.get(key)?.split(' ');
          return exceptArray?.some((except: string) => scopesArray?.includes(except) || role === except) || false;
        });
        const shouldInclude: boolean = declaredBy.length === 0 || hasException;
        if (shouldInclude) {
          const value: unknown = this.applyAdjustment(toSerialize[key], key, role, prototypeNames, localTypeNames, applyCallerRules ? typeNames : []);
          newObject[key] = this.redactValue(value, key, typeNames, scopes, role, ancestors, false, []);
        }
        return newObject;
      }, {});
    } finally {
      ancestors.delete(toSerialize);
    }
  }

  /**
   * Adjustments are functions written for one model's value. They run for that
   * class (and, at the response root, for the type passed by the caller), not
   * for every nested value that happens to use the same property name.
   */
  private applyAdjustment(
    value: unknown,
    key: string,
    role: string | undefined,
    prototypeNames: string[],
    localTypeNames: string[],
    callerTypeNames: string[],
  ): unknown {
    if (!role) return value;
    const ownerNames: string[] = prototypeNames.length ? prototypeNames : localTypeNames;
    const names: string[] = JSONRedactingSerializer.unique(ownerNames.concat(callerTypeNames));
    const owner: string | undefined = names.find((name: string) => !!redactionAdjustments.get(name)?.get(key)?.[role]);
    if (!owner) return value;
    return redactionAdjustments.get(owner).get(key)[role](value);
  }

  /**
   * Produces a value that JSON.stringify can write without exposing redacted
   * names. A toJSON() result is redacted with the names of the object that
   * produced it, since JSON.stringify would otherwise write it unchanged.
   */
  private redactValue(
    value: unknown,
    key: string,
    typeNames: string[],
    scopes?: string,
    role?: string,
    ancestors: Set<unknown> = new Set(),
    applyCallerRules: boolean = false,
    localTypeNames: string[] = [],
  ): unknown {
    let toSerialize: any = value;
    let names: string[] = typeNames;
    let locals: string[] = localTypeNames;
    const valueType: string = typeof value;
    if (value && (valueType === 'object' || valueType === 'function' || valueType === 'bigint') && typeof (value as any).toJSON === 'function') {
      locals = JSONRedactingSerializer.getPrototypeNames(Object.getPrototypeOf(value));
      names = typeNames.concat(locals);
      toSerialize = (value as any).toJSON(key);
    }

    if (typeof toSerialize !== 'object' || !toSerialize) return toSerialize;
    if (toSerialize instanceof String || toSerialize instanceof Number || toSerialize instanceof Boolean) return toSerialize.valueOf();

    if (Array.isArray(toSerialize)) {
      if (ancestors.has(toSerialize)) throw new TypeError('Converting circular structure to JSON');
      ancestors.add(toSerialize);
      try {
        return toSerialize.map((element: unknown, index: number) => this.redactValue(element, String(index), names, scopes, role, ancestors, applyCallerRules, locals));
      } finally {
        ancestors.delete(toSerialize);
      }
    }

    return this.redact(toSerialize, names, scopes, role, ancestors, applyCallerRules, locals);
  }

  private static unique(names: string[]): string[] {
    const seen: Set<string> = new Set();
    return names.filter((name: string) => {
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }

  private flatDeep(arr: any, d = 1): any[] {
    return d > 0 ? arr.reduce((acc: string | any[], val: any) => acc.concat(Array.isArray(val) ? this.flatDeep(val, d - 1) : val), [])
        : arr.slice();
  }
}
