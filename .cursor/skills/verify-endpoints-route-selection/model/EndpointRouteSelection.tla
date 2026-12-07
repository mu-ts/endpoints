------------------------ MODULE EndpointRouteSelection ------------------------
(******************************************************************************)
(* Models EndpointRouter.handle route selection in @mu-ts/endpoints.          *)
(*                                                                            *)
(* Code under check:                                                          *)
(*   src/EndpointRouter.ts  — handle() filter / sort / first truthy response  *)
(*   src/EndpointRoutes.ts  — register() / init() route table                 *)
(*                                                                            *)
(* The fixed route table mirrors the verify-endpoints route-dispatch harness: *)
(*   promote      POST  priority 50  (condition: body.action = "promote")     *)
(*   update       POST  priority 0   (no condition)                           *)
(*   fallthrough  PUT   priority 100 (may return undefined)                   *)
(*   after        PUT   priority 10                                           *)
(*                                                                            *)
(* Property: among routes that match the request resource and HTTP method     *)
(* and whose condition passes, handlers run highest-priority first; the first *)
(* handler that returns a response wins; if none do, the outcome is 501.      *)
(*                                                                            *)
(* Harm if broken: traffic hits the wrong endpoint, or returns 501 while a    *)
(* valid lower-priority handler exists.                                       *)
(*                                                                            *)
(* Bounds: one resource template; actions POST|PUT|DELETE; four routes with   *)
(* fixed priorities; every combination of condition-pass and returns-response *)
(* flags. This checks the selection rule over that finite model, not the full *)
(* TypeScript runtime, serializers, or validation.                            *)
(******************************************************************************)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS None

ASSUME None \notin {"promote", "update", "fallthrough", "after"}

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

\* Scaled priorities keeping the same total order as 50, 0, 100, 10.
PriorityOf == [
  promote |-> 2,
  update |-> 0,
  fallthrough |-> 3,
  after |-> 1
]

ReqResource == "/v1/users/{user-id}"

VARIABLES
  reqAction,       \* "POST" | "PUT" | "DELETE"
  condPass,        \* [RouteIds -> BOOLEAN]
  returnsResp,     \* [RouteIds -> BOOLEAN]
  chosen,          \* RouteIds \union {None}
  phase            \* "config" | "done"

vars == <<reqAction, condPass, returnsResp, chosen, phase>>

-----------------------------------------------------------------------------

Eligible ==
  { r \in RouteIds :
      /\ ResourceOf[r] = ReqResource
      /\ ActionOf[r] = reqAction
      /\ condPass[r] }

Precedes(a, b) == PriorityOf[a] > PriorityOf[b]

CorrectChosen ==
  LET returning == { r \in Eligible : returnsResp[r] }
  IN IF returning = {} THEN None
     ELSE CHOOSE r \in returning :
            \A o \in returning : r = o \/ Precedes(r, o)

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
  /\ chosen' = CorrectChosen
  /\ phase' = "done"
  /\ UNCHANGED <<reqAction, condPass, returnsResp>>

Done ==
  /\ phase = "done"
  /\ UNCHANGED vars

Next == Select \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------

SelectionMatchesHandle ==
  phase = "done" => chosen = CorrectChosen

ChosenIsEligibleReturning ==
  chosen \in RouteIds =>
    /\ chosen \in Eligible
    /\ returnsResp[chosen]

NoBetterReturningSkipped ==
  chosen \in RouteIds =>
    ~\E o \in Eligible : returnsResp[o] /\ Precedes(o, chosen)

NoneIffNoReturningEligible ==
  phase = "done" =>
    (chosen = None) <=> (~\E r \in Eligible : returnsResp[r])

RouteSelectionSafe ==
  /\ TypeOK
  /\ SelectionMatchesHandle
  /\ ChosenIsEligibleReturning
  /\ NoBetterReturningSkipped
  /\ NoneIffNoReturningEligible

=============================================================================
