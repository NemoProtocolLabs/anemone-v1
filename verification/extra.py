"""Source-linked slices from Position and the pinned SuiSystem dependency."""
from pathlib import Path
import subprocess

REV = '6f6f095c246733e7b155abebb63a4e64d64e17b9'


def system_source(module):
    repo = Path.home()/'.move/git'/('https___github_com_MystenLabs_sui_git_'+REV)
    rel = 'crates/sui-framework/packages/sui-system/sources/'+module+'.move'
    return subprocess.check_output(['git','-C',str(repo),'show',REV+':'+rel], text=True)


def extra(src):
    construct = src.split('let stake = sui_system::request_add_stake_non_entry',1)[1].split(';',1)[1]
    construct = construct.split('if (term_epochs >= BONUS_TERM)',1)[0].replace('&stake','stake')
    staking = system_source('staking_pool')
    rewards = staking.split('fun withdraw_rewards(',1)[1].split('let mut reward_withdraw_amount',1)[1].split('\n}',1)[0]
    activation = system_source('validator').split('let stake_epoch = ',1)[1].split(';',1)[0]
    # Alternative preconditions for the same function need separate prover targets.
    credit = src.split('fun take_credit(',1)[1].split('\n}',1)[0].replace('df::exists(', 'df::exists_(')
    indexed = credit.replace('id: ID): u64 {', 'id: ID, j: u64): u64 {')
    return f"""
fun active_claim({indexed}
}}
fun absent_claim({credit}
}}
fun construct(stake: &StakedSui, pool: &Pool, validator: address, term_epochs: u64,
    flexible: bool, yield_bps: u64, exit_bps: u64, ctx: &mut TxContext): Position {{
    {construct}
    position
}}
fun native_epoch(ctx: &TxContext): u64 {{ {activation} }}
fun native_rewards(rewards_pool: &mut Balance<SUI>, total_sui_withdraw_amount: u64,
    principal_withdraw_amount: u64): Balance<SUI> {{
    let mut reward_withdraw_amount{rewards.replace('pool.rewards_pool','rewards_pool')}
}}
"""
