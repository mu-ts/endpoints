------------------------ MODULE EndpointRouteSelection ------------------------
(******************************************************************************)
(* Models EndpointRouter.handle route selection in @mu-ts/endpoints.          *)
(*                                                                            *)
(* Code under check:                                                          *)
(*   src/EndpointRouter.ts  — handle() filter / sort / first truthy response  *)
(*   src/EndpointRoutes.ts  — register() / init() route table                 *)
(*                                                                            *)
(* Fixed route table (priorities scaled, same order as 100/50/10/0):          *)
(*   fallthrough  PUT   priority 3                                            *)
(*   promote      POST  priority 2                                            *)
(*   after        PUT   priority 1                                            *)
(*   update       POST  priority 0                                            *)
(*                                                                            *)
(* Two layers (must differ or the check is tautological):                     *)
(*   ImplChosen  — operational scan of Eligible in try-order (SortDescending  *)
(*                 TRUE mirrors handle(); FALSE is ascending / broken).       *)
(*   PropertyChosen — declarative: highest-priority returning eligible, or    *)
(*                 None (501). Always descending; independent of the scan.    *)
(*                                                                            *)
(* Invariant RouteSelectionSafe: ImplChosen = PropertyChosen.                 *)
(* With SortDescending = FALSE the invariant fails (see Broken cfg).          *)
(*                                                                            *)
(* This finite model does not execute TypeScript. Product-code conformance is *)
(* scripts/check-route-selection.js.                                          *)
(******************************************************************************)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS None, SortDescending

ASSUME
  /\ None \notin {"promote", "update", "fallthrough", "after"}
  /\ SortDescending \in BOOLEAN

RouteIds == {"promote", "update", "fallthrough", "after"}

ResourceOf == [
  promote |-> "/v1/users/{user-id}",
  update |-> "/v1/users/{user-id}",
  fallthrough |-> "/v1/users/{user-id}",
  after |-> "/v1/users/{user-id}"
]

ActionOf == [
  promote |-> "POST",
  update |-> "POST",
  fallthrough |-> "PUT",
  after |-> "PUT"
]

PriorityOf == [
  promote |-> 2,
  update |-> 0,
  fallthrough |-> 3,
  after |-> 1
]

ReqResource == "/v1/users/{user-id}"

VARIABLES
  reqAction,
  condPass,
  returnsResp,
  chosen,
  phase

vars == <<reqAction, condPass, returnsResp, chosen, phase>>

-----------------------------------------------------------------------------

Eligible ==
  { r \in RouteIds :
      /\ ResourceOf[r] = ReqResource
      /\ ActionOf[r] = reqAction
      /\ condPass[r] }

\* Declarative total order used by the property (always descending priority).
HigherPriority(a, b) == PriorityOf[a] > PriorityOf[b]

\* Operational try-order: descending when SortDescending, else ascending.
TryPrecedes(a, b) ==
  IF SortDescending THEN HigherPriority(a, b) ELSE HigherPriority(b, a)

\* Operational scan over a finite remaining set (enumerable for TLC).
\* Picks the next candidate in try-order, like handle()'s sorted for-loop.
RECURSIVE ScanSet(_)
ScanSet(remaining) ==
  IF remaining = {} THEN None
  ELSE LET next == CHOOSE r \in remaining :
                     \A o \in remaining : r = o \/ TryPrecedes(r, o)
       IN IF returnsResp[next] THEN next
          ELSE ScanSet(remaining \ {next})

ImplChosen == ScanSet(Eligible)

\* Declarative property: max-priority returning eligible, else None.
PropertyChosen ==
  LET returning == { r \in Eligible : returnsResp[r] }
  IN IF returning = {} THEN None
     ELSE CHOOSE r \in returning :
            \A o \in returning : r = o \/ HigherPriority(r, o)

-----------------------------------------------------------------------------

TypeOK ==
  /\ reqAction \in {"POST", "PUT", "DELETE"}
  /\ condPass \in [RouteIds -> BOOLEAN]
  /\ returnsResp \in [RouteIds -> BOOLEAN]
  /\ chosen \in RouteIds \union {None}
  /\ phase \in {"config", "done"}

Init ==
  /\ reqAction \in {"POST", "PUT", "DELETE"}
  /\ condPass \in [RouteIds -> BOOLEAN]
  /\ returnsResp \in [RouteIds -> BOOLEAN]
  /\ chosen = None
  /\ phase = "config"

Select ==
  /\ phase = "config"
  /\ chosen' = ImplChosen
  /\ phase' = "done"
  /\ UNCHANGED <<reqAction, condPass, returnsResp>>

Done ==
  /\ phase = "done"
  /\ UNCHANGED vars

Next == Select \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------

\* Impl must match the declarative highest-priority-returning rule.
SelectionMatchesProperty ==
  phase = "done" => chosen = PropertyChosen

ChosenIsEligibleReturning ==
  chosen \in RouteIds =>
    /\ chosen \in Eligible
    /\ returnsResp[chosen]

NoHigherPriorityReturningSkipped ==
  chosen \in RouteIds =>
    ~\E o \in Eligible : returnsResp[o] /\ HigherPriority(o, chosen)

NoneIffNoReturningEligible ==
  phase = "done" =>
    (chosen = None) <=> (~\E r \in Eligible : returnsResp[r])

RouteSelectionSafe ==
  /\ TypeOK
  /\ SelectionMatchesProperty
  /\ ChosenIsEligibleReturning
  /\ NoHigherPriorityReturningSkipped
  /\ NoneIffNoReturningEligible

=============================================================================
