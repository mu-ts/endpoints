# JSON body

JSON body parsing turns an `application/json` request body into `request.body` for the handler.

## Sub-features

- `json-parse` deserializes a JSON object for Content-Type application/json.
- `json-roundtrip` returns the parsed body in the response.

## How to get to it (user POV)

- Register `@post('/path')`, export `HttpHandler.instance().router().handle`, send an API Gateway event with a JSON body and content-type header.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Echo body.** Run `control-endpoints drive json-body`. Step `json-deserialize` has status `200` and `body.seen.hello` equal to `world`.
- **Proof.** Read `artifacts/json-body/<run-id>/json-body.json`.

## Gotchas

- Content-Type lookup is case-insensitive.
- Malformed JSON returns 400 `Malformed request body.` (covered under validation/malformed paths, not this feature's green path).
