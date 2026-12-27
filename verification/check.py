"""Local proof harness. Never patch the release package."""
from pathlib import Path
import subprocess
import tempfile
import hashlib
import re
from pool import check_pool
from extra import extra
from lifecycle import check_lifecycle

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / 'anemone_savings/sources/position.move'


def replace_once(s, a, b):
    if s.count(a) != 1:
        raise ValueError(f'Unexpected source, review {a!r}')
    return s.replace(a, b)


def harness(src):
    # Take guards before the first external operation on each path.
    def body(name, end):
        return src.split('fun ' + name + '(', 1)[1].split(') {', 1)[1].split(end, 1)[0].strip()

    opening = replace_once(body('open', 'sync('), '&principal', 'principal')
    capacity = src.split('sync(pool, ctx.epoch());', 1)[1].split('let stake =', 1)[0].strip()
    units = src.split('units: (position.', 1)[1].split(', bonus:', 1)[0]
    redeem = body('redeem', 'settle(')
    exit_guard = body('exit', 'settle(')
    binding = replace_once(body('settle', 'let Position {'),
                           'transfer::receiving_object_id(&stake)', 'receipt_id')
    # Separate redistribution from settlement, return the treasury balance
    # instead of constructing a coin and sending it via the runtime.
    settlement = src.split('let mut payout = sui_system::request_withdraw_stake_non_entry', 1)[1]
    settlement = settlement.split(';', 1)[1].split('if (revenue > 0)', 1)[0]
    settlement = replace_once(settlement, 'allocate(pool, ctx.epoch());', '')
    return f"""
fun slot_checks(pool: &Pool, term_epochs: u64, position: &Position, flexible: bool): u128 {{
    {capacity}
    if (term_epochs >= BONUS_TERM) (position.{units} else 0
}}
fun opening_checks(ctx: &TxContext, reviewed_epoch: u64, principal: &Coin<SUI>,
    term_epochs: u64, pool: &Pool, yield_bps: u64, exit_bps: u64) {{
    {opening}
}}
fun withdrawal_checks(position: &Position, pool: &Pool, ctx: &TxContext,
    receipt_id: ID, early: bool, reviewed_epoch: u64) {{
    if (early) {{ {exit_guard} }} else {{ {redeem} }};
    {binding}
}}
fun settlement_slice(pool: &mut Pool, payout: &mut Balance<SUI>, principal_mist: u64,
    bonus: u64, early: bool, yield_bps: u64, exit_bps: u64): Balance<SUI> {{
    {settlement}
    payout.split(revenue)
}}
"""


def prove(src, directory):
    # The proof framework spells dynamic_field::exists with a trailing underscore.
    module = replace_once(src, 'df::exists(', 'df::exists_(')
    module += harness(src) + (HERE / 'specs.move.in').read_text()
    module += extra(src) + (HERE / 'extra.move.in').read_text()
    (directory / 'sources').mkdir(exist_ok=True)
    (directory / 'sources/position.move').write_text(module)
    (directory / 'Move.toml').write_text((HERE / 'Move.toml.in').read_text())
    return subprocess.run(['sui-prover', '--skip-fetch-latest-git-deps', '--timeout', '30',
                           '--force-timeout', '--ci'], cwd=directory, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, text=True, timeout=300)


def main():
    src = SOURCE.read_text()
    digest = hashlib.sha256(src.encode()).hexdigest()
    print('position.move SHA-256', digest, flush=True)
    # Prevent changes outside extracted blocks silently inheriting these proofs.
    if digest != '9b24b5fda6e2ec40d43bcc99d365793ce0ac055e7afd1f53ff0235b58bd52b84':
        raise RuntimeError('Source changed. Review extraction boundaries and assumptions before re-pinning.')
    check_pool()
    check_lifecycle()
    with tempfile.TemporaryDirectory() as work:
        good = prove(src, Path(work))
        expected = {'fee', 'unlock', 'weight', 'maturity', 'opening', 'withdrawal', 'settlement', 'slot', 'construct', 'activation', 'rewards', 'credit',
                    'roundtrip', 'active', 'absent'}
        for phase in ['Check', 'Assume', 'SpecNoAbortCheck']:
            found = set(re.findall(r'✅ position::(\w+)_spec_' + phase + r'\b', good.stdout))
            if found != expected or good.returncode or 'Verification successful' not in good.stdout:
                raise RuntimeError(good.stdout)
            print('PASS', phase, ', '.join(sorted(found)), flush=True)
    # Deliberately omit the pending bonus on exit in an isolated copy.
    broken = replace_once(src, 'pool.carry + share + bonus', 'pool.carry + share')
    with tempfile.TemporaryDirectory() as work:
        bad = prove(broken, Path(work))
        if (bad.returncode != 1 or 'error: prover::ensures does not hold' not in bad.stdout
                or 'ensures(pool.carry ==' not in bad.stdout or 'settlement_spec' not in bad.stdout):
            raise RuntimeError('Missing expected counterexample.\n' + bad.stdout)
        print('PASS negative control: missing bonus rejected by settlement_spec carry postcondition')


if __name__ == '__main__':
    main()
