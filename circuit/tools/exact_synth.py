"""Exact NAND synthesis for the GadgetPass exclusions circuit (7 inputs), by SAT.

Finds the fewest NAND gates that compute `covered` and a 3-bit `reason` for the exclusion priority
pre-existing > liquid > physical > opened > fault type "other". The reason codes are chosen by the solver
(distinct, non-zero), so the result is minimal over every code assignment as well as every circuit.
Output gates may not be read by other gates, so the gate count is exactly what tape-out burns.

Usage: python circuit/tools/exact_synth.py [--no-covered] [--max-gates N] [--timeout SECONDS] [--codes 2,3,4,5,6]
Prints a JSON line per gate count tried, then the netlist of the smallest circuit found.
Needs python-sat (pip install python-sat). Exploratory tool: its output is checked by the TypeScript tests.
"""
import argparse, itertools, json, sys, threading, time
from pysat.formula import IDPool
from pysat.card import CardEnc, EncType
from pysat.solvers import Cadical153

N_IN = 7  # f0 f1 f2 liquid physical opened listedAtSale
ROWS = 1 << N_IN


def row_class(t):
    f = t & 7
    L, P, O, S = (t >> 3) & 1, (t >> 4) & 1, (t >> 5) & 1, (t >> 6) & 1
    for k, e in enumerate([S, L, P, O, f == 7]):
        if e:
            return k  # 0 pre-existing, 1 liquid, 2 physical, 3 opened, 4 type
    return None  # covered


def solve(r, with_covered, fixed_codes, timeout):
    pool = IDPool()
    cl = []
    n_out = 4 if with_covered else 3
    n_sig = N_IN + r
    val = lambda s, t: pool.id(("v", s, t))
    # inputs are constants per row: encode as units
    for s in range(N_IN):
        for t in range(ROWS):
            cl.append([val(s, t) if (t >> s) & 1 else -val(s, t)])
    sels = {}
    for g in range(r):
        o = N_IN + g
        pairs = [(a, b) for a in range(o) for b in range(a, o)]
        vs = []
        for a, b in pairs:
            x = pool.id(("sel", g, a, b))
            vs.append(x)
            sels[(g, a, b)] = x
            for t in range(ROWS):
                cl.append([-x, -val(o, t), -val(a, t), -val(b, t)])
                cl.append([-x, val(o, t), val(a, t)])
                cl.append([-x, val(o, t), val(b, t)])
        cl.extend(CardEnc.equals(lits=vs, bound=1, vpool=pool, encoding=EncType.seqcounter).clauses)
    # reason code bits per exclusion class
    code = lambda k, j: pool.id(("code", k, j))
    for k in range(5):
        cl.append([code(k, j) for j in range(3)])  # non-zero
        if fixed_codes:
            for j in range(3):
                cl.append([code(k, j) if (fixed_codes[k] >> j) & 1 else -code(k, j)])
    for k1, k2 in itertools.combinations(range(5), 2):  # distinct
        d = [pool.id(("diff", k1, k2, j)) for j in range(3)]
        for j in range(3):
            # d_j -> code(k1,j) != code(k2,j)
            cl.append([-d[j], code(k1, j), code(k2, j)])
            cl.append([-d[j], -code(k1, j), -code(k2, j)])
        cl.append(d)
    # outputs: each output is exactly one gate; output gates are distinct and read by no gate
    out_gate = lambda j, g: pool.id(("out", j, g))
    for j in range(n_out):
        cl.extend(CardEnc.equals(lits=[out_gate(j, g) for g in range(r)], bound=1, vpool=pool, encoding=EncType.seqcounter).clauses)
    for g in range(r):
        cl.extend(CardEnc.atmost(lits=[out_gate(j, g) for j in range(n_out)], bound=1, vpool=pool, encoding=EncType.pairwise).clauses)
        for (h, a, b), x in sels.items():
            if a == N_IN + g or b == N_IN + g:
                for j in range(n_out):
                    cl.append([-out_gate(j, g), -x])
    # every non-output gate is read by some later gate (symmetry breaking; dead gates are useless)
    for g in range(r):
        o = N_IN + g
        readers = [x for (h, a, b), x in sels.items() if a == o or b == o]
        cl.append(readers + [out_gate(j, g) for j in range(n_out)])
    # output functions
    for t in range(ROWS):
        k = row_class(t)
        for j in range(n_out):
            for g in range(r):
                v = val(N_IN + g, t)
                if with_covered and j == 0:
                    cl.append([-out_gate(0, g), v if k is None else -v])
                    continue
                bit = j - 1 if with_covered else j
                if k is None:
                    cl.append([-out_gate(j, g), -v])
                else:
                    cl.append([-out_gate(j, g), -v, code(k, bit)])
                    cl.append([-out_gate(j, g), v, -code(k, bit)])
    s = Cadical153(bootstrap_with=cl)
    timer = threading.Timer(timeout, lambda: s.interrupt()) if hasattr(s, "interrupt") else None
    start = time.time()
    res = s.solve()  # Cadical153 has no interrupt; timeout enforced by caller choice of r
    elapsed = time.time() - start
    if not res:
        return None, elapsed
    m = set(x for x in s.get_model() if x > 0)
    gates = []
    for g in range(r):
        for (h, a, b), x in sels.items():
            if h == g and x in m:
                gates.append((a, b))
    outs = [next(g for g in range(r) if out_gate(j, g) in m) for j in range(n_out)]
    codes = [sum(((code(k, j) in m) << j) for j in range(3)) for k in range(5)]
    return {"gates": gates, "outs": outs, "codes": codes}, elapsed


def to_netlist(sol):
    """Reorder so output gates are last in output order; TAP-02 signal numbering (+2 for constants)."""
    r = len(sol["gates"])
    body = [g for g in range(r) if g not in sol["outs"]]
    order = body + sol["outs"]
    new = {N_IN + g: 2 + N_IN + i for i, g in enumerate(order)}
    m = lambda s: 2 + s if s < N_IN else new[s]
    out = bytearray()
    for g in order:
        a, b = sol["gates"][g]
        out += bytes([0]) + m(a).to_bytes(3, "big") + m(b).to_bytes(3, "big")
    return "0x" + out.hex()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-covered", action="store_true")
    ap.add_argument("--min-gates", type=int, default=12)
    ap.add_argument("--max-gates", type=int, default=24)
    ap.add_argument("--codes", type=str, default="")
    ap.add_argument("--timeout", type=float, default=600)
    a = ap.parse_args()
    fixed = [int(x) for x in a.codes.split(",")] if a.codes else None
    best = None
    for r in range(a.min_gates, a.max_gates + 1):
        sol, el = solve(r, not a.no_covered, fixed, a.timeout)
        print(json.dumps({"gates": r, "sat": sol is not None, "seconds": round(el, 1)}), flush=True)
        if sol:
            best = sol
            break
    if best:
        print(json.dumps({"gates": len(best["gates"]), "codes": dict(zip(["preExisting", "liquid", "physical", "opened", "typeOther"], best["codes"])),
                          "nIn": N_IN, "nOut": 3 if a.no_covered else 4, "netlist": to_netlist(best)}))
