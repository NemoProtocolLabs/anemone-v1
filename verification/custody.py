"""Induction over a partial bijection. Abstract IDs are positive integers, zero means absent."""
import subprocess
from pathlib import Path


def verify(name, premises, conclusion, expect='unsat'):
    # x,y range over arbitrary (possibly unrelated) keys. Instantiate the
    # old inverse laws only at x and y. No bounded enumeration or quantifiers.
    smt=f"""(set-logic QF_AUFLIA)
(declare-const f (Array Int Int))
(declare-const g (Array Int Int))
(declare-const p Int) (declare-const r Int)
(declare-const x Int) (declare-const y Int)
(assert (and (> p 0) (> r 0) (> x 0) (> y 0)))
(define-fun inverse ((a (Array Int Int)) (b (Array Int Int)) (i Int)) Bool
  (or (= (select a i) 0)
      (and (> (select a i) 0) (= (select b (select a i)) i))))
{premises}
(check-sat)
(assert (not {conclusion}))
(check-sat)"""
    r=subprocess.run(['z3','-in'],input=smt,text=True,capture_output=True,timeout=15,check=True)
    if r.stdout.split()!=['sat',expect]:
        raise RuntimeError(r.stdout+'\n'+smt)
    print('PASS',name,'(sat, '+expect+')')


def check_custody():
    old='(assert (and (inverse f g x) (inverse g f y)))'
    create='(assert (and (= (select f p) 0) (= (select g r) 0)))'
    close='(assert (and (= (select f p) r) (= (select g r) p)))'
    verify('empty partial bijection','(assert (and (= (select f x) 0) (= (select g y) 0)))',
           '(and (inverse f g x) (inverse g f y))')
    for name,guard,receipt,parent in [('open',create,'r','p'),('settle',close,'0','0')]:
        updates=f"""
(define-fun after_f () (Array Int Int) (store f p {receipt}))
(define-fun after_g () (Array Int Int) (store g r {parent}))"""
        claim=f"""(and (inverse after_f after_g x) (inverse after_g after_f y)
          (= (select after_f p) {receipt}) (= (select after_g r) {parent})
          (=> (distinct x p) (= (select after_f x) (select f x)))
          (=> (distinct y r) (= (select after_g y) (select g y))))"""
        verify(name+' preserves both inverse laws and unrelated bindings',old+guard+updates,claim)
    verify('negative control: consuming only the parent breaks inverse',
           old+close+'(assert (= y r))','(inverse g (store f p 0) y)','sat')
    # Cross-check the source mapping by inspection of fixed, ordered statements.
    # This is a regression guard only, not a parser or a proof of VM behavior.
    src=(Path(__file__).resolve().parents[1]/'anemone_savings/sources/position.move').read_text()
    for part in ['let stake = sui_system::request_add_stake_non_entry(system, principal, validator, ctx);',
                 'staked_sui_id: object::id(&stake),',
                 'assert!(coin::value(&creation_payment) == position.creation_fee_mist, E_CREATION_FEE);',
                 'pool.creation_revenue = pool.creation_revenue + (position.creation_fee_mist as u128);',
                 'transfer::public_transfer(creation_payment, pool.treasury);',
                 'transfer::public_transfer(stake, object::id_address(&position));',
                 'transfer::transfer(position, ctx.sender());',
                 'settle(system, position, stake, pool, false, ctx);',
                 'settle(system, position, stake, pool, true, ctx);',
                 'let position_id = object::uid_to_inner(&id);',
                 'let stake = transfer::public_receive(&mut id, stake);',
                 'object::delete(id);',
                 'let bonus = take_credit(pool, position_id);',
                 'let mut payout = sui_system::request_withdraw_stake_non_entry(system, stake, ctx);',
                 'transfer::public_transfer(coin::from_balance(payout.split(revenue), ctx), pool.treasury);',
                 'transfer::public_transfer(coin::from_balance(payout, ctx), owner);']:
        if part not in src:
            raise ValueError('Review mapping: '+part)
        src=src.split(part,1)[1]
    print('PASS source wiring regression guard')


if __name__=='__main__':
    check_custody()
