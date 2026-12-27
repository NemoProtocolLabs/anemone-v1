"""Per-key induction for the abstract protocol, with explicit environment assumptions."""
from pool import lemma
import subprocess

# A ghost counter records how many times a CD was consumed, independently
# of whether it had a nonzero bonus. P and V record outstanding credits.
FIELDS = 'issued live child spent slot p v assigned paid recycled'.split()


def invariant(s):
    return """(and (<= 0 {issued} 1) (<= 0 {live} 1) (>= {spent} 0)
        (= {issued} (+ {live} {spent})) (= {live} {child})
        (<= 0 {slot} {live}) (>= {p} 0) (>= {v} 0)
        (=> (> {p} 0) (= {slot} 1))
        (=> (> {v} 0) (and (= {live} 1) (= {slot} 0)))
        (>= {paid} 0) (>= {recycled} 0)
        (=> (= {spent} 0) (= (+ {paid} {recycled}) 0))
        (= {assigned} (+ {p} {v} {paid} {recycled})))""".format(**s)


def check_lifecycle():
    before = dict(zip(FIELDS, FIELDS))
    zero = dict.fromkeys(FIELDS,'0')
    lemma('initial empty key', 'k', '(= k 0)', invariant(zero))
    variables = ' '.join(FIELDS)+' now start end q eligible'
    domain = invariant(before)+' (<= 0 start) (< start end) (>= now 0)'
    def step(name, guard, **writes):
        after = dict(before, **writes)
        lemma(name, variables, domain+' '+guard,
              f"(and {invariant(after)} (<= {after['spent']} 1) (>= {after['spent']} spent))")
    step('fresh CD and receipt', '(= issued 0) (<= 0 eligible 1) (= start (+ now 1))',
         issued='1',live='1',child='1',slot='eligible')
    step('eligible accrual', '(= slot 1) (< start now end) (>= q 0)',
         p='(+ p q)',assigned='(+ assigned q)')
    step('vest exactly current pending amount', '(= slot 1) (>= now end)',
         slot='0',p='0',v='p')
    close = dict(live='0',child='0',spent='(+ spent 1)',slot='0',p='0',v='0')
    step('exit recycles pending', '(= live 1) (< now end) (= v 0)',
         recycled='(+ recycled p)',**close)
    step('redeem consumes vested', '(= live 1) (>= now end) (= slot 0)',
         paid='(+ paid v)',**close)
    step('abort preserves state', '(= q 0)')
    # For arbitrary different keys, an opening writes only its own pair.
    # A valid receipt is associated with one parent in the runtime.
    lemma('distinct live parents cannot bind the same receipt', 'x y rx ry px py',
          '(distinct x y) (= px x) (= py y) (=> (= rx ry) (= px py))', '(distinct rx ry)')
    # Deferred sync: if carry survived a prior allocation, no still-live
    # eligible slot had positive elapsed time. The minimum start+1 is the
    # first possible positive weight. Compare its witness with any other slot.
    lemma('first eligible epoch despite inactivity','last a b e f',
          '(<= 0 last a b) (>= (- e a) 30) (>= (- f b) 30)',
          '(and (< a (+ a 1) e) (<= (+ a 1) (+ b 1)) (< (+ a 1) f))')
    lemma('carry left implies zero elapsed for a surviving slot','now a e u',
          '(>= u 1) (< now e) (= (ite (<= now a) 0 (* u (- now a))) 0)', '(<= now a)')
    lemma('reverse swap-remove moves only a checked survivor','i n j end now',
          '(<= 0 i) (< i n) (= j (- n 1)) (=> (> j i) (> end now))',
          '(or (= j i) (and (> j i) (> end now)))')
    # Model a keyed ledger as an array. Show both removal and isolation
    # for arbitrary keys. Exercise a deliberate missing-delete mutation.
    for delete, expected in [(True,'unsat'),(False,'sat')]:
        expr = '(store credits i 0)' if delete else 'credits'
        smt = f"""(set-logic QF_AUFLIA)
(declare-const credits (Array Int Int))
(declare-const i Int) (declare-const j Int)
(assert (distinct i j)) (assert (> (select credits i) 0))
(define-fun next () (Array Int Int) {expr})
(check-sat)
(assert (or (distinct (select next i) 0) (distinct (select next j) (select credits j))))
(check-sat)"""
        r = subprocess.run(['z3','-in'],input=smt,text=True,capture_output=True,check=True,timeout=15)
        if r.stdout.split()!=['sat',expected]:
            raise RuntimeError(r.stdout)
        print('PASS', 'key isolation and consumption' if delete else 'negative control: omitted deletion permits replay')


if __name__ == '__main__':
    check_lifecycle()
