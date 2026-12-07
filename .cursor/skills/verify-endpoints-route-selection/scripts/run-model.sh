#!/usr/bin/env bash
# Run the TLA+ route-selection model. Prefer /statechart for reading results.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODEL_DIR="$SKILL_DIR/model"
MODEL="$MODEL_DIR/EndpointRouteSelection.tla"
CFG="$MODEL_DIR/EndpointRouteSelection.cfg"
VIEW="$MODEL_DIR/view.mjs"
OUT="${1:-}"
PROOF_DIR="$SKILL_DIR/proof/tlc"
mkdir -p "$PROOF_DIR"

STATECHART="$(find "$HOME/.cursor/plugins" -path '*/skills/statechart/scripts/statechart' 2>/dev/null | head -n1 || true)"

if [[ -n "$STATECHART" && -x "$STATECHART" ]]; then
  if [[ -z "$OUT" ]]; then
    OUT="$(mktemp -d /tmp/endpoints-route-selection-statechart-XXXXXX)"
  fi
  mkdir -p "$OUT"
  if [[ -n "$(ls -A "$OUT" 2>/dev/null || true)" ]]; then
    echo "out dir must be empty: $OUT" >&2
    exit 2
  fi
  echo "Running /statechart via $STATECHART (OUT=$OUT)"
  set +e
  "$STATECHART" "$MODEL" --config "$CFG" --view "$VIEW" --out "$OUT"
  sc=$?
  set -e
  if [[ "$sc" -eq 0 && -n "$(ls -A "$OUT" 2>/dev/null || true)" ]]; then
    echo "Read $OUT/report.md with /statechart. Do not copy statechart CLI flags into other docs."
    exit 0
  fi
  echo "statechart did not produce a report (exit $sc); falling back to TLC" >&2
fi

TLA2TOOLS="${TLA2TOOLS:-}"
if [[ -z "$TLA2TOOLS" ]]; then
  for candidate in /tmp/tla/tla2tools.jar "$HOME/tla/tla2tools.jar"; do
    if [[ -f "$candidate" ]]; then TLA2TOOLS="$candidate"; break; fi
  done
fi
if [[ -z "$TLA2TOOLS" || ! -f "$TLA2TOOLS" ]]; then
  echo "Set TLA2TOOLS to tla2tools.jar (Java 11+). Download: https://github.com/tlaplus/tlaplus/releases" >&2
  exit 2
fi
JAVA_BIN="${JAVA:-java}"
LOG="$PROOF_DIR/tlc-$(date -u +%Y%m%dT%H%M%SZ).log"
echo "Running TLC with $TLA2TOOLS"
(
  cd "$MODEL_DIR"
  "$JAVA_BIN" -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC -config EndpointRouteSelection.cfg -workers auto -deadlock EndpointRouteSelection
) | tee "$LOG"
echo "TLC log: $LOG"
