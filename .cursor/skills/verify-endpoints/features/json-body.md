# JSON body

JSON body parsing turns an `application/json` request body into `event.body` while keeping the original string on `event.rawBody` for the handler.

## Sub-features

- `json-parse` deserializes a JSON object for `Content-Type: application/json`.
- `raw-preserve` exposes the original body string as `rawBody`.

## How to get to it (user POV)

- Register a POST (or other) `@endpoint`, export `EndpointRouter.handle`, and send an API Gateway event with a JSON body and Content-Type header.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Echo body.** Run `control-endpoints drive json-body`. Step `json-deserialize` has status `200`, `seenBody.hello` equal to `world`, `seenBody.n` equal to `3`, and `rawBody` equal to the exact request string.
- **Proof.** Read `artifacts/json-body/<run-id>/json-body.json`.

## Gotchas

- Content-Type is read from several header capitalizations; the harness sets `Content-Type: application/json`.
- Non-JSON content types deserialize to `undefined` body in the default serializer.
- Empty or whitespace-only bodies become `undefined`, not an empty object.
