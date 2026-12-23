/**
 * CORS values for responses from methods decorated with `@cors`. Library-generated error responses
 * do not get these headers. A field that is not set adds no header.
 * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#the_http_response_headers
 */
export interface HttpCORS {
  /**
     * Value for `Access-Control-Allow-Origin`. When not set, the response has no
     * `Access-Control-Allow-Origin` header. The library never defaults to `*`.
     * Browsers reject a credentialed response with `*`, so use one exact origin with `allowCredentials`.
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#access-control-allow-origin
     */
  allowOrigin?: string;

  /**
     * Used in concert with origin, this will allow different subdomains on the TLD to
     * access the resource.
     * (optional)
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Vary
     */
  vary?: string;

  /**
     * Limits how long the OPTION response can be cached by the browser for, in seconds.
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#access-control-max-age
     */
  maxAge?: number;

  /**
     * When `true`, sends `Access-Control-Allow-Credentials: true`. Set `allowOrigin` to one exact origin, not `*`.
     * Browsers reject a credentialed response when `Access-Control-Allow-Origin` is `*`.
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Access-Control-Allow-Credentials
     */
  allowCredentials?: boolean;

  /**
     * Generally kept in sync with allowedMethods with the addition of 'OPTIONS'
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#access-control-request-method
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Access-Control-Request-Method
     */
  requestMethod?: string;

  /**
     * Determines what methods the browser will be permitted to send back
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#access-control-allow-methods
     */
  allowedMethods?: string[];

  /**
     * Request headers the browser may send. `*` does not cover `Authorization`, so list it by name.
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#access-control-allow-headers
     */
  allowHeaders?: string[];

  /**
     * The header values that should be returned to the browser in the response.
     * (optional)
     * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Vary
     */
  exposeHeaders?: string[];
}
