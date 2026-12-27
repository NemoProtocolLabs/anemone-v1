/// Anemone V1: one owner, one native stake, immutable epoch terms.
module anemone_savings::position;

use sui::balance::{Self, Balance};
use sui::dynamic_field as df;
use sui::coin::{Self, Coin};
use sui::event;
use sui::sui::SUI;
use sui::transfer::{Self, Receiving};
use sui_system::staking_pool::{Self, StakedSui};
use sui_system::sui_system::{Self, SuiSystemState};

const E_TERM: u64 = 0;
const E_AMOUNT: u64 = 1;
const E_OWNER: u64 = 2;
const E_LOCKED: u64 = 3;
const E_STAKE: u64 = 4;
const E_OVERFLOW: u64 = 5;
const E_REVIEW_EPOCH: u64 = 6;
const MIN_STAKE_MIST: u64 = 1_000_000_000;
/// About four years at 24 hours per epoch. Activation precedes the term.
const MAX_TERM_EPOCHS: u64 = 1_460;
const MAX_U64: u64 = 18_446_744_073_709_551_615;

const E_POOL: u64 = 7;
const E_CAPACITY: u64 = 8;
const E_TERMS: u64 = 9;
const E_UNSEALED: u64 = 10;
const MAX_ACTIVE: u64 = 64;
const BONUS_TERM: u64 = 30;
const YIELD_BPS: u64 = 1000;
const STRICT_CREATION_BPS: u64 = 5;
const FLEXIBLE_CREATION_BPS: u64 = 10;
const E_CREATION_FEE: u64 = 11;
const EXIT_BPS: u64 = 2000;

/// One pool per publication. It can hold only reward money, never the stake.
public struct Pool has key {
    id: UID,
    treasury: address,
    sealed: bool,
    funds: Balance<SUI>,
    carry: u64,
    exit_revenue: u128,
    yield_revenue: u128,
    active: vector<Slot>,
    creation_revenue: u128,
}

public struct Slot has store, drop {
    position: ID, start: u64, end: u64, units: u128, bonus: u64,
}

fun init(ctx: &mut TxContext) { create_pool(false, ctx) }

/// No deposits until this package's original UpgradeCap has been consumed.
/// There is no unseal, rate setter, emergency exit, or treasury redirect.
public fun seal(pool: &mut Pool, cap: sui::package::UpgradeCap) {
    assert!(!pool.sealed && object::id_to_address(&sui::package::upgrade_package(&cap))
        == std::type_name::original_id<Position>(), E_UNSEALED);
    sui::package::make_immutable(cap);
    pool.sealed = true;
}

fun create_pool(sealed: bool, ctx: &mut TxContext) {
    transfer::share_object(Pool {
        id: object::new(ctx), treasury: ctx.sender(), sealed, funds: balance::zero(),
        carry: 0, exit_revenue: 0, yield_revenue: 0, creation_revenue: 0, active: vector[],
    });
}

#[test_only]
public fun setup_pool(ctx: &mut TxContext) { create_pool(true,ctx) }

/// No `store`: external modules cannot transfer, wrap, freeze or share this object.
/// The StakedSui is object-owned by this UID, released only by an authorized settlement.
public struct Position has key {
    id: UID,
    owner: address,
    validator: address,
    staked_sui_id: ID,
    principal_mist: u64,
    activation_epoch: u64,
    term_epochs: u64,
    unlock_epoch: u64,
    pool_id: ID, flexible: bool, yield_bps: u64, exit_bps: u64, creation_fee_mist: u64,
}

public struct PositionOpened has copy, drop {
    position_id: ID, staked_sui_id: ID, owner: address, validator: address,
    principal_mist: u64, activation_epoch: u64, term_epochs: u64, unlock_epoch: u64,
    pool_id: ID, flexible: bool, yield_bps: u64, exit_bps: u64, creation_fee_mist: u64,
}

public struct PositionRedeemed has copy, drop {
    position_id: ID, staked_sui_id: ID, owner: address,
    principal_mist: u64, returned_mist: u64, redeemed_epoch: u64,
    early: bool, forfeited: u64, bonus: u64, yield_fee: u64, exit_share: u64,
}

/// The sender receives one Position for the requested native stake.
/// Execution must occur in the reviewed epoch, even if the signer already approved.
public fun open(
    system: &mut SuiSystemState, principal: Coin<SUI>, validator: address,
    term_epochs: u64, reviewed_epoch: u64,
    pool: &mut Pool, flexible: bool, yield_bps: u64, exit_bps: u64, creation_payment: Coin<SUI>, ctx: &mut TxContext,
) {
    assert!(ctx.epoch() == reviewed_epoch, E_REVIEW_EPOCH);
    assert!(term_epochs >= 1 && term_epochs <= MAX_TERM_EPOCHS, E_TERM);
    assert!(coin::value(&principal) >= MIN_STAKE_MIST, E_AMOUNT);
    assert!(pool.sealed, E_UNSEALED);
    assert!(yield_bps == YIELD_BPS && exit_bps == EXIT_BPS, E_TERMS);
    sync(pool, ctx.epoch());
    if (term_epochs >= BONUS_TERM) assert!(pool.active.length() < MAX_ACTIVE, E_CAPACITY);
    let stake = sui_system::request_add_stake_non_entry(system, principal, validator, ctx);
    let activation_epoch = staking_pool::stake_activation_epoch(&stake);
    let position = Position {
        id: object::new(ctx), pool_id: object::id(pool), flexible, yield_bps, exit_bps, owner: ctx.sender(), validator,
        staked_sui_id: object::id(&stake),
        creation_fee_mist: creation_fee(staking_pool::staked_sui_amount(&stake), flexible),
        principal_mist: staking_pool::staked_sui_amount(&stake),
        activation_epoch, term_epochs, unlock_epoch: checked_unlock_epoch(activation_epoch, term_epochs),
    };
    if (term_epochs >= BONUS_TERM) {
        pool.active.push_back(Slot {
            position: object::id(&position), start: activation_epoch, end: position.unlock_epoch,
            units: (position.principal_mist as u128) * (if (flexible) 10 else 12), bonus: 0,
        });
    };
    assert!(coin::value(&creation_payment) == position.creation_fee_mist, E_CREATION_FEE);
    pool.creation_revenue = pool.creation_revenue + (position.creation_fee_mist as u128);
    transfer::public_transfer(creation_payment, pool.treasury);
    event::emit(PositionOpened {
        creation_fee_mist: position.creation_fee_mist,
        pool_id: position.pool_id, flexible, yield_bps, exit_bps,
        position_id: object::id(&position), staked_sui_id: position.staked_sui_id,
        owner: position.owner, validator, principal_mist: position.principal_mist,
        activation_epoch, term_epochs, unlock_epoch: position.unlock_epoch,
    });
    transfer::public_transfer(stake, object::id_address(&position));
    transfer::transfer(position, ctx.sender());
}

fun checked_unlock_epoch(activation_epoch: u64, term_epochs: u64): u64 {
    assert!(term_epochs <= MAX_U64 - activation_epoch, E_OVERFLOW);
    activation_epoch + term_epochs
}

fun weight(slot: &Slot, epoch: u64): u128 {
    if (epoch <= slot.start || epoch >= slot.end) 0
    else slot.units * ((epoch - slot.start) as u128)
}

/// Bounded scan. Use u256 for amount × weight. Assign residual MIST to the
/// largest weight (smallest position ID on ties) so no later cohort can claim dust.
fun allocate(pool: &mut Pool, epoch: u64) {
    if (pool.carry == 0) return;
    let mut total = 0u128;
    let mut largest = 0;
    let mut best = 0;
    let mut i = 0;
    while (i < pool.active.length()) {
        let w = weight(&pool.active[i], epoch);
        total = total + w;
        if (w > largest || (w == largest && object::id_to_address(&pool.active[i].position).to_u256()
            < object::id_to_address(&pool.active[best].position).to_u256())) {
            best = i;
            largest = w;
        };
        i = i + 1;
    };
    if (total == 0) return;
    let amount = pool.carry;
    i = 0;
    while (i < pool.active.length()) {
        let slot = &mut pool.active[i];
        let part = (((amount as u256) * (weight(slot, epoch) as u256) / (total as u256)) as u64);
        slot.bonus = slot.bonus + part;
        pool.carry = pool.carry - part;
        i = i + 1;
    };
    let slot = &mut pool.active[best];
    slot.bonus = slot.bonus + pool.carry;
    pool.carry = 0;
}

/// Settle carry at the first eligible epoch, even after long inactivity.
/// Move vested credits out of the active set without forcing redemption.
fun sync(pool: &mut Pool, epoch: u64) {
    let mut first = MAX_U64;
    let mut i = 0;
    while (i < pool.active.length()) {
        let slot = &pool.active[i];
        if (slot.start + 1 < first) first = slot.start + 1;
        i = i + 1;
    };
    if (first <= epoch) allocate(pool, first);
    while (i > 0) {
        i = i - 1;
        if (pool.active[i].end <= epoch) {
            let slot = pool.active.swap_remove(i);
            if (slot.bonus > 0) df::add(&mut pool.id, slot.position, slot.bonus);
        };
    };
}

fun take_credit(pool: &mut Pool, id: ID): u64 {
    if (df::exists(&pool.id, id)) return df::remove(&mut pool.id, id);
    let mut i = 0;
    while (i < pool.active.length()) {
        if (pool.active[i].position == id) return pool.active.swap_remove(i).bonus;
        i = i + 1;
    };
    0
}

fun creation_fee(principal: u64, flexible: bool): u64 {
    fee(principal, if (flexible) FLEXIBLE_CREATION_BPS else STRICT_CREATION_BPS)
}

fun fee(amount: u64, bps: u64): u64 {
    (((amount as u128) * (bps as u128) / 10000) as u64)
}

public fun redeem(
    system: &mut SuiSystemState, position: Position, stake: Receiving<StakedSui>,
    pool: &mut Pool, ctx: &mut TxContext,
) {
    assert!(ctx.epoch() >= position.unlock_epoch, E_LOCKED);
    settle(system, position, stake, pool, false, ctx);
}

/// A pending cancellation cannot roll over into a forfeiting exit.
public fun exit(
    system: &mut SuiSystemState, position: Position, stake: Receiving<StakedSui>,
    pool: &mut Pool, reviewed_epoch: u64, ctx: &mut TxContext,
) {
    assert!(ctx.epoch() == reviewed_epoch, E_REVIEW_EPOCH);
    assert!(position.flexible && ctx.epoch() < position.unlock_epoch, E_LOCKED);
    settle(system, position, stake, pool, true, ctx);
}

fun settle(
    system: &mut SuiSystemState, position: Position, stake: Receiving<StakedSui>,
    pool: &mut Pool, early: bool, ctx: &mut TxContext,
) {
    assert!(ctx.sender() == position.owner, E_OWNER);
    assert!(position.pool_id == object::id(pool), E_POOL);
    assert!(transfer::receiving_object_id(&stake) == position.staked_sui_id, E_STAKE);
    let Position {
        mut id, owner, validator: _, staked_sui_id, principal_mist, pool_id: _, flexible: _,
        activation_epoch: _, creation_fee_mist: _, term_epochs: _, unlock_epoch: _, yield_bps, exit_bps,
    } = position;
    let position_id = object::uid_to_inner(&id);
    let stake = transfer::public_receive(&mut id, stake);
    object::delete(id);
    sync(pool, ctx.epoch());
    let bonus = take_credit(pool, position_id);
    let mut payout = sui_system::request_withdraw_stake_non_entry(system, stake, ctx);
    if (!early) { payout.join(pool.funds.split(bonus)); };
    let income = if (payout.value() > principal_mist) payout.value() - principal_mist else 0;
    let forfeited = if (early) income else 0;
    let yield_fee = if (early) 0 else fee(income, yield_bps);
    let exit_share = fee(forfeited, exit_bps);
    if (early) {
        let share = forfeited - exit_share;
        pool.funds.join(payout.split(share));
        pool.carry = pool.carry + share + bonus;
        allocate(pool, ctx.epoch());
    };
    pool.exit_revenue = pool.exit_revenue + (exit_share as u128);
    pool.yield_revenue = pool.yield_revenue + (yield_fee as u128);
    let revenue = exit_share + yield_fee;
    if (revenue > 0) {
        transfer::public_transfer(coin::from_balance(payout.split(revenue), ctx), pool.treasury);
    };
    event::emit(PositionRedeemed {
        position_id, staked_sui_id, owner, principal_mist, returned_mist: payout.value(),
        redeemed_epoch: ctx.epoch(), early, forfeited, bonus, yield_fee, exit_share,
    });
    transfer::public_transfer(coin::from_balance(payout, ctx), owner);
}

public fun is_matured(position: &Position, ctx: &TxContext): bool { ctx.epoch() >= position.unlock_epoch }
public fun owner(position: &Position): address { position.owner }
public fun unlock_epoch(position: &Position): u64 { position.unlock_epoch }
public fun activation_epoch(position: &Position): u64 { position.activation_epoch }
public fun principal_mist(position: &Position): u64 { position.principal_mist }
public fun staked_sui_id(position: &Position): ID { position.staked_sui_id }

#[test, expected_failure(abort_code = E_OVERFLOW)]
fun epoch_overflow_rejected() {
    checked_unlock_epoch(MAX_U64, 1);
}

#[test]
fun weighted_bonus_and_vesting() {
    let mut ctx = tx_context::dummy();
    let a = object::id_from_address(@0xa);
    let b = object::id_from_address(@0xb);
    let mut pool = Pool {
        id: object::new(&mut ctx), sealed: true, treasury: @0xc,
        funds: balance::create_for_testing(22400), carry: 22400, exit_revenue: 0, yield_revenue: 0, creation_revenue: 0,
        active: vector[
            Slot { position: a, start: 5, end: 35, units: 14400, bonus: 0 },
            Slot { position: b, start: 5, end: 35, units: 8000, bonus: 0 },
        ],
    };
    allocate(&mut pool, 5);
    assert!(pool.carry == 22400);
    sync(&mut pool, 35);
    assert!(pool.active.is_empty() && pool.carry == 0);
    assert!(take_credit(&mut pool, a) == 14400);
    assert!(take_credit(&mut pool, a) == 0);
    assert!(take_credit(&mut pool, b) == 8000);
    let Pool {id, sealed: _, treasury: _, funds, carry: _, exit_revenue: _, yield_revenue: _, creation_revenue: _, active: _} = pool;
    id.delete();
    balance::destroy_for_testing(funds);
}

#[test]
fun fee_boundaries() {
    assert!(creation_fee(MIN_STAKE_MIST, false) == 500_000);
    assert!(creation_fee(MIN_STAKE_MIST, true) == 1_000_000);
    assert!(creation_fee(MAX_U64, false) == MAX_U64 / 2000);
    assert!(creation_fee(MAX_U64, true) == MAX_U64 / 1000);
    assert!(fee(MAX_U64, 1000) == MAX_U64 / 10);
    assert!(fee(9, 1000) == 0 && fee(9, 2000) == 1);
    assert!(fee(0, 1000) == 0);
}

#[test_only]
public fun pool_totals(pool: &Pool): (u64, u64, u128, u128) {
    (pool.funds.value(), pool.carry, pool.exit_revenue, pool.yield_revenue)
}
