import { authviaRestSecurityHeaders } from './securityHeaders';

export abstract class Headers {
  private static defaults: Record<string, string> = {};

  private constructor() {}

  /**
   * Headers applied to every response the Router returns, including library-generated
   * 400 / 404 / 500 / 501 responses. Values on a response override these defaults.
   *
   * Do not set Server or X-Powered-By (information disclosure).
   *
   * @param defaults to set on every response.
   */
  public static default(defaults: Record<string, string>): void {
    this.defaults = { ...defaults };
  }

  /**
   * Opt in to the Authvia REST security header set (STEW-3835).
   */
  public static useAuthviaRestDefaults(overrides?: Record<string, string>): void {
    this.defaults = authviaRestSecurityHeaders(overrides);
  }

  public static get(overrides?: Record<string, string>): Record<string, string> {
    const merged: Record<string, string> = {};
    Headers.assign(merged, this.defaults);
    if (overrides) Headers.assign(merged, overrides);
    return merged;
  }

  private static assign(target: Record<string, string>, source: Record<string, string>): void {
    for (const [name, value] of Object.entries(source)) {
      const wanted: string = name.toLowerCase();
      for (const existing of Object.keys(target)) {
        if (existing !== name && existing.toLowerCase() === wanted) delete target[existing];
      }
      Object.defineProperty(target, name, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }

  /**
   * Case-insensitive header lookup. API Gateway v2 lowercases header names.
   */
  public static find(headers: Record<string, string> | undefined, name: string): string | undefined {
    if (!headers) return undefined;
    const wanted: string = name.toLowerCase();
    const key: string | undefined = Object.keys(headers).find((candidate: string) => candidate.toLowerCase() === wanted);
    return key === undefined ? undefined : headers[key];
  }

  public static resetForTests(): void {
    this.defaults = {};
  }
}
