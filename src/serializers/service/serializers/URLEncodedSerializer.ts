import { HttpSerializer } from '../../model/HttpSerializer';

export class URLEncodedSerializer implements HttpSerializer {
  contentType(): string {
    return 'application/x-www-form-urlencoded';
  }

  /**
   *
   * @param body in the querystring format, converted to an object.
   * @returns
   */
  public request?(body: string): object {
    return body.split('&')
      .reduce((accumulator: Record<string, string>, kvp: string) => {
        const separator: number = kvp.indexOf('=');
        const key: string = separator === -1 ? kvp : kvp.substring(0, separator);
        const value: string = separator === -1 ? '' : kvp.substring(separator + 1);
        accumulator[URLEncodedSerializer.decode(key)] = URLEncodedSerializer.decode(value);
        return accumulator;
      }, {});
  }

  private static decode(component: string): string {
    return decodeURIComponent(component.replaceAll('+', ' '));
  }

  /**
   *
   * @param body string or buffers are returned, objects are expected to be flat.
   * @returns
   */
  public response?(body: Record<string, string>): Buffer {
    if (typeof body === 'string') return Buffer.from(body, 'utf-8');
    if (Buffer.isBuffer(body)) return body;
    return Buffer.from(Object.keys(body)
      .map((key: string) => `${key}=${encodeURIComponent(body[key])}`)
      .join('&'), 'utf-8');
  }
}
