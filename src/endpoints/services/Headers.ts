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
    return { ...this.defaults, ...overrides };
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
