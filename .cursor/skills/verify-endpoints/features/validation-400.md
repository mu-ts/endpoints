# Validation 400

Request validation runs AJV against the schema attached to `@post` / `@put` / etc. Failed validation returns 400 with attribute/keyword/message errors and does not echo submitted secret values.

## Sub-features

- `validate-required` fails when a required field is missing.
- `validate-no-echo` keeps submitted secret strings out of the response body.

## How to get to it (user POV)

- Attach a validation schema to `@post(path, schema)`, then invoke the Lambda with a body that violates the schema.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Missing required.** Run `control-endpoints drive validation-400`. Step `validation-400` has status `400`, an `errors` array containing `attribute: name` / `keyword: required`, and response text that does not contain `SECRET-ZIP`.
- **Proof.** Read `artifacts/validation-400/<run-id>/validation-400.json`.

## Gotchas

- Default validator is AJV via `HttpHandler.instance().validation('ajv')` (also the default when unset).
- Library-generated 400s use default headers only; they never force `Access-Control-Allow-Origin: *`.
