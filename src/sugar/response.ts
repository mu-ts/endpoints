import { HttpResponse } from '../endpoints/model/HttpResponse';

export function response(statusCode?: number, body?: HttpResponse['body'], headers?: Record<string, string>, statusDescription?: string): HttpResponse {
  return {
    body,
    statusCode,
    statusDescription,
    headers,
    isBase64Encoded: false,
  };
}
