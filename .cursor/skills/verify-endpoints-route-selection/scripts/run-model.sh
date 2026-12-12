#!/usr/bin/env bash
# Run the TLA+ route-selection model (correct + broken cfgs). Prefer /statechart for charts.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODEL_DIR="$SKILL_DIR/model"
MODEL="$MODEL_DIR/EndpointRouteSelection.tla"
CFG_OK="$MODEL_DIR/EndpointRouteSelection.cfg"
CFG_BROKEN="$MODEL_DIR/EndpointRouteSelectionBroken.cfg"
VIEW="$MODEL_DIR/view.mjs"
OUT="${1:-}"
PROOF_DIR="$SKILL_DIR/proof/tlc"
mkdir -p "$PROOF_DIR"

TLA2TOOLS="${TLA2TOOLS:-$HOME/tla/tla2tools.jar}"
JAR_SOURCES='Set TLA2TOOLS to a trusted tla2tools.jar (Java 11+) or install one at $HOME/tla/tla2tools.jar. Jars under /tmp are refused: any local user can plant one there. Download: https://github.com/tlaplus/tlaplus/releases'
if [[ ! -f "$TLA2TOOLS" ]]; then
  echo "No tla2tools.jar at $TLA2TOOLS. $JAR_SOURCES" >&2
  exit 2
fi
# realpath also catches symlinks into /tmp and macOS /private/tmp. Assigned so a failure exits under set -e.
JAR_REAL="$(realpath "$TLA2TOOLS")"
case "$JAR_REAL" in
  /tmp/* | /private/tmp/*)
    echo "Refusing $TLA2TOOLS: it resolves under /tmp. $JAR_SOURCES" >&2
    exit 2
    ;;
esac
JAVA_BIN="${JAVA:-java}"

for required in "$MODEL" "$CFG_OK" "$CFG_BROKEN"; do
  if [[ ! -f "$required" ]]; then
    echo "Missing required model file: $required" >&2
    exit 2
  fi
done

# TLC prints this exact line when RouteSelectionSafe fails.
INVARIANT_VIOLATION_MARK='Invariant RouteSelectionSafe is violated'

run_tlc() {
  local cfg="$1"
  local label="$2"
  local expect_fail="${3:-0}"
  local log="$PROOF_DIR/tlc-${label}-$(date -u +%Y%m%dT%H%M%SZ).log"
  echo "Running TLC ($label) with $cfg"
  set +e
  # Capture stdout+stderr. This TLC build writes invariant errors to stdout;
  # other builds may use stderr — merge both so the negative control is reliable.
  (
    cd "$MODEL_DIR"
    "$JAVA_BIN" -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC -config "$(basename "$cfg")" -workers auto -deadlock EndpointRouteSelection
  ) >"$log" 2>&1
  local ec=$?
  set -e
  cat "$log"

  if [[ "$expect_fail" -eq 0 ]]; then
    if [[ "$ec" -ne 0 ]]; then
      echo "TLC $label expected PASS, got exit $ec (log $log)" >&2
      exit "$ec"
    fi
    if grep -F -q "$INVARIANT_VIOLATION_MARK" "$log"; then
      echo "TLC $label exited 0 but log reports invariant violation (log $log)" >&2
      exit 1
    fi
    if ! grep -F -q 'Model checking completed. No error has been found.' "$log"; then
      echo "TLC $label missing success marker in log $log" >&2
      exit 1
    fi
    echo "TLC $label PASS (log $log)"
  else
    # Negative control: only accept a real RouteSelectionSafe violation.
    if [[ "$ec" -eq 0 ]]; then
      echo "TLC $label expected FAIL (PreferExactFirst=FALSE), got PASS (log $log)" >&2
      exit 1
    fi
    if ! grep -F -q "$INVARIANT_VIOLATION_MARK" "$log"; then
      echo "TLC $label exited $ec without '$INVARIANT_VIOLATION_MARK' — not a valid negative control (log $log)" >&2
      exit 1
    fi
    echo "TLC $label FAIL as expected — RouteSelectionSafe violated (log $log)"
  fi
}

STATECHART="$(find "$HOME/.cursor/plugins" -path '*/skills/statechart/scripts/statechart' 2>/dev/null | head -n1 || true)"
if [[ -n "$STATECHART" && -x "$STATECHART" && -n "$OUT" ]]; then
  mkdir -p "$OUT"
  if [[ -z "$(ls -A "$OUT" 2>/dev/null || true)" ]]; then
    echo "Attempting /statechart chart into $OUT"
    set +e
    TLA2TOOLS="$TLA2TOOLS" JAVA="$JAVA_BIN" "$STATECHART" "$MODEL" --config "$CFG_OK" --view "$VIEW" --out "$OUT"
    set -e
  fi
fi

run_tlc "$CFG_OK" "pass" 0
run_tlc "$CFG_BROKEN" "broken" 1
echo "Model check complete: correct cfg passes; PreferExactFirst=FALSE cfg violates RouteSelectionSafe."
