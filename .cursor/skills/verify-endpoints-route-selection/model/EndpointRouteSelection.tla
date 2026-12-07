------------------------ MODULE EndpointRouteSelection ------------------------
(******************************************************************************)
(* Models Router.handle route lookup in @mu-ts/endpoints v4.                  *)
(*                                                                            *)
(* Code: src/endpoints/services/Router.ts                                     *)
(*   route = routes[`${resource}:${action}`]                                  *)
(*        ?? routes[`${resource}:ANY`]                                        *)
(*   missing → 501                                                            *)
(*                                                                            *)
(* Property: an exact path:action registration is preferred over path:ANY;    *)
(* if neither exists the outcome is 501 (None).                               *)
(*                                                                            *)
(* Harm if broken: wrong handler runs (ANY shadows exact) or valid ANY routes *)
(* never fire / unmatched paths do not 501.                                   *)
(*                                                                            *)
(* ImplChosen uses PreferExactFirst (TRUE = product code). Broken cfg sets it *)
(* FALSE so ANY is preferred and RouteSelectionSafe fails.                    *)
(******************************************************************************)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS None, PreferExactFirst

ASSUME
  /\ None \notin {"create", "catchAll", "onlyGet"}
  /\ PreferExactFirst \in BOOLEAN

RouteIds == {"create", "catchAll", "onlyGet"}

PathOf == [
  create |-> "/items",
  catchAll |-> "/items",
  onlyGet |-> "/readonly"
]

ActionOf == [
  create |-> "POST",
  catchAll |-> "ANY",
  onlyGet |-> "GET"
]

VARIABLES
  reqResource,
  reqAction,
  chosen,
  phase

vars == <<reqResource, reqAction, chosen, phase>>

-----------------------------------------------------------------------------

ExactMatch ==
  { r \in RouteIds : PathOf[r] = reqResource /\ ActionOf[r] = reqAction }

AnyMatch ==
  { r \in RouteIds : PathOf[r] = reqResource /\ ActionOf[r] = "ANY" }

\* Product lookup order: exact, then ANY.
PropertyChosen ==
  IF ExactMatch # {} THEN CHOOSE r \in ExactMatch : TRUE
  ELSE IF AnyMatch # {} THEN CHOOSE r \in AnyMatch : TRUE
  ELSE None

\* Operational scan of the registry (independent of PropertyChosen text).
\* PreferExactFirst=TRUE mirrors Router.handle; FALSE prefers ANY first (broken).
ImplChosen ==
  IF PreferExactFirst THEN
    IF ExactMatch # {} THEN CHOOSE r \in ExactMatch : TRUE
    ELSE IF AnyMatch # {} THEN CHOOSE r \in AnyMatch : TRUE
    ELSE None
  ELSE
    IF AnyMatch # {} THEN CHOOSE r \in AnyMatch : TRUE
    ELSE IF ExactMatch # {} THEN CHOOSE r \in ExactMatch : TRUE
    ELSE None

-----------------------------------------------------------------------------

TypeOK ==
  /\ reqResource \in {"/items", "/readonly", "/missing"}
  /\ reqAction \in {"GET", "POST", "PUT", "DELETE"}
  /\ chosen \in RouteIds \union {None}
  /\ phase \in {"config", "done"}

Init ==
  /\ reqResource \in {"/items", "/readonly", "/missing"}
  /\ reqAction \in {"GET", "POST", "PUT", "DELETE"}
  /\ chosen = None
  /\ phase = "config"

Select ==
  /\ phase = "config"
  /\ chosen' = ImplChosen
  /\ phase' = "done"
  /\ UNCHANGED <<reqResource, reqAction>>

Done ==
  /\ phase = "done"
  /\ UNCHANGED vars

Next == Select \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------

SelectionMatchesProperty ==
  phase = "done" => chosen = PropertyChosen

ExactBeatsAny ==
  phase = "done" =>
    (ExactMatch # {} => chosen \in ExactMatch)

NoneIffNoMatch ==
  phase = "done" =>
    (chosen = None) <=> (ExactMatch = {} /\ AnyMatch = {})

RouteSelectionSafe ==
  /\ TypeOK
  /\ SelectionMatchesProperty
  /\ ExactBeatsAny
  /\ NoneIffNoMatch

=============================================================================
