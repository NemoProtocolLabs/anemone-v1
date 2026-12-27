"""Inductive arithmetic lemmas for the abstract pool, checked with Z3 CLI."""
import subprocess


def lemma(name, variables, assumptions, claim):
    # Variables are arbitrary integers. Require a live domain before checking
    # that no assignment in it violates the postcondition.
    decls = '\n'.join(f'(declare-const {v} Int)' for v in variables.split())
    smt = f"""(set-logic QF_NIA)
{decls}
(assert (and {assumptions}))
(check-sat)
(assert (not {claim}))
(check-sat)
"""
    result = subprocess.run(['z3', '-in', '-T:12'], input=smt, text=True,
                            capture_output=True, timeout=16, check=True)
    if result.stdout.split() != ['sat', 'unsat']:
        raise RuntimeError(f'{name}: {result.stdout} {result.stderr}\n{smt}')
    print('PASS', name, '(sat, unsat)')


def check_pool():
    u64 = 2**64 - 1
    max_weight = u64 * 12 * 1459
    lemma('weight and numerator widths', 'n w s a',
          f'(<= 0 n 63) (<= 0 w {max_weight}) (<= 0 s (* n {max_weight})) (<= 0 a {u64})',
          f'(and (<= (+ s w) (* (+ n 1) {max_weight})) (< (+ s w) {2**128}) (< (* a w) {2**256}))')

    # A is the original carry, T the fixed sum of weights. For each prefix
    # S is its weight sum, P its floor payments, N its length.
    def invariant(s, p, n):
        return f"""(and (<= 0 {p} A)
           (<= 0 (- (* A {s}) (* {p} T)) (* {n} (- T 1))))"""
    domain = f'(<= 0 A {u64}) (> T 0)'
    lemma('empty prefix', 'A T', domain, invariant('0', '0', '0'))
    lemma('integer quotient', 'A T w q', domain + ' (<= 0 w T) (= q (div (* A w) T))',
          '(and (<= 0 q A) (<= 0 (- (* A w) (* q T)) (- T 1)) (=> (= w 0) (= q 0)))')
    lemma('one more slot', 'A T S P N w q',
          domain + ' (<= 0 N 63) (<= 0 S T) (<= 0 w (- T S)) ' + invariant('S', 'P', 'N') +
          ' (<= 0 q A) (<= 0 (- (* A w) (* q T)) (- T 1))',
          invariant('(+ S w)', '(+ P q)', '(+ N 1)'))
    lemma('residual below slot count', 'A T P N',
          domain + ' (<= 1 N 64) ' + invariant('T', 'P', 'N'),
          '(and (<= 0 (- A P)) (< (- A P) N) (= A (+ P (- A P))))')

    # Initially use slot 0 as the candidate. Compare with an arbitrary
    # previously seen (x,k) to prove preservation of the running maximum.
    def ahead(w, i, v, j):
        return f'(or (> {w} {v}) (and (= {w} {v}) (<= {i} {j})))'
    choose = '(or (> w b) (and (= w b) (< i j)))'
    bw, bi = f'(ite {choose} w b)', f'(ite {choose} i j)'
    lemma('residual winner ordering', 'w i b j x k', ahead('b', 'j', 'x', 'k'),
          f"(and {ahead(bw, bi, 'x', 'k')} {ahead(bw, bi, 'w', 'i')})")

    # F = balance, C = carry, B = active bonuses, V = vested credits.
    ledger = f'(<= 0 F {u64}) (>= C 0) (>= B 0) (>= V 0) (= F (+ C B V))'
    lemma('zero initialization', 'F C B V', '(= F 0) (= C 0) (= B 0) (= V 0)', f'(and {ledger})')
    lemma('credit from carry, including dust', 'F C B V q', ledger + ' (<= 0 q C)',
          '(and (= F (+ (- C q) (+ B q) V)) (<= 0 (+ B q) F))')
    lemma('vesting', 'F C B V d', ledger + ' (<= 0 d B)',
          '(and (= F (+ C (- B d) (+ V d))) (<= 0 (+ V d) F))')
    lemma('mature withdrawal', 'F C B V d', ledger + ' (<= 0 d V)',
          '(and (= (- F d) (+ C B (- V d))) (<= C (- F d)))')
    lemma('early exit before redistribution', 'F C B V d r',
          ledger + f' (<= 0 d B) (<= 0 r (- {u64} F))',
          '(and (= (+ F r) (+ (+ C d r) (- B d) V)) (<= 0 (+ C d r) (+ F r)))')


if __name__ == '__main__':
    check_pool()
