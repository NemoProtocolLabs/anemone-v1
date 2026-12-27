#[test_only]
module anemone_savings::position_tests;

use anemone_savings::position::{Self, Position, Pool};
use sui::balance;
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario;
use sui_system::staking_pool::StakedSui;
use sui_system::sui_system::SuiSystemState;
use sui_system::test_runner::{Self, TestRunner};

const OWNER: address = @0xA;
const ATTACKER: address = @0xB;

fun deposit(runner: &mut TestRunner, term: u64, reviewed_epoch: u64) {
    open_mode(runner, term, reviewed_epoch, false, 10_000_000_000);
}

fun open_mode(runner: &mut TestRunner, term: u64, reviewed: u64, flexible: bool, value: u64) {
    let validator = runner.genesis_validator_addresses()[0];
    position::setup_pool(runner.scenario_mut().ctx());
    runner.set_sender(OWNER);
    let sc = runner.scenario_mut();
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::open(&mut system, coin::mint_for_testing<SUI>(value, sc.ctx()), validator,
        term, reviewed, &mut pool, flexible, 1000, 2000,
        coin::mint_for_testing<SUI>(value / (if (flexible) 1000 else 2000), sc.ctx()), sc.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    runner.set_sender(OWNER);
}

fun setup(term: u64): TestRunner {
    let mut runner = test_runner::new().build();
    deposit(&mut runner, term, 0);
    runner
}

fun advance(runner: &mut TestRunner) {
    balance::destroy_for_testing(runner.advance_epoch(option::none()));
}

fun redeem(runner: &mut TestRunner) {
    let scenario = runner.scenario_mut();
    let position = scenario.take_from_sender<Position>();
    let receiving = test_scenario::receiving_ticket_by_id<StakedSui>(position::staked_sui_id(&position));
    let mut system = scenario.take_shared<SuiSystemState>();
    let mut pool = scenario.take_shared<Pool>();
    position::redeem(&mut system, position, receiving, &mut pool, scenario.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
}

#[test]
fun native_stake_epoch_and_exact_maturity() {
    let mut runner = setup(1);
    let scenario = runner.scenario_mut();
    let position = scenario.take_from_sender<Position>();
    assert!(position::owner(&position) == OWNER);
    assert!(position::activation_epoch(&position) == 1);
    assert!(position::unlock_epoch(&position) == 2);
    assert!(position::principal_mist(&position) == 10_000_000_000);
    assert!(!position::is_matured(&position, scenario.ctx()));
    test_scenario::return_to_sender(scenario, position);
    advance(&mut runner);
    advance(&mut runner);
    redeem(&mut runner);
    runner.set_sender(OWNER);
    let payout = runner.scenario_mut().take_from_sender<Coin<SUI>>();
    assert!(coin::value(&payout) == 10_000_000_000);
    coin::burn_for_testing(payout);
    assert!(!test_scenario::has_most_recent_for_sender<Position>(runner.scenario_mut()));
    runner.finish();
}

#[test, expected_failure(abort_code = 3, location = anemone_savings::position)]
fun redemption_before_activation_rejected() {
    let mut runner = setup(1);
    redeem(&mut runner);
    runner.finish();
}

#[test, expected_failure(abort_code = 3, location = anemone_savings::position)]
fun activation_is_not_maturity() {
    let mut runner = setup(1);
    advance(&mut runner);
    redeem(&mut runner);
    runner.finish();
}

#[test, expected_failure(abort_code = 3, location = anemone_savings::position)]
fun one_epoch_before_maturity_rejected() {
    let mut runner = setup(3);
    advance(&mut runner);
    advance(&mut runner);
    advance(&mut runner);
    redeem(&mut runner);
    runner.finish();
}

#[test, expected_failure(abort_code = 2, location = anemone_savings::position)]
fun attacker_rejected_even_if_position_supplied() {
    let mut runner = setup(1);
    advance(&mut runner);
    advance(&mut runner);
    runner.set_sender(ATTACKER);
    let scenario = runner.scenario_mut();
    // Test-only inventory bypass: exercises Core owner check in addition to Sui input ownership.
    let position = test_scenario::take_from_address<Position>(scenario, OWNER);
    let receiving = test_scenario::receiving_ticket_by_id<StakedSui>(position::staked_sui_id(&position));
    let mut system = scenario.take_shared<SuiSystemState>();
    let mut pool = scenario.take_shared<Pool>();
    position::redeem(&mut system, position, receiving, &mut pool, scenario.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    runner.finish();
}

#[test, expected_failure(abort_code = 0, location = anemone_savings::position)]
fun zero_term_rejected() { setup(0).finish(); }

#[test, expected_failure(abort_code = 6, location = anemone_savings::position)]
fun stale_review_after_epoch_change_rejected() {
    let mut runner = test_runner::new().build();
    advance(&mut runner);
    deposit(&mut runner, 1, 0);
    runner.finish();
}

#[test, expected_failure(abort_code = 6, location = anemone_savings::position)]
fun future_review_rejected() {
    let mut runner = test_runner::new().build();
    deposit(&mut runner, 1, 1);
    runner.finish();
}

#[test]
fun fresh_review_after_epoch_change_uses_new_activation() {
    let mut runner = test_runner::new().build();
    advance(&mut runner);
    deposit(&mut runner, 1, 1);
    let scenario = runner.scenario_mut();
    let position = scenario.take_from_sender<Position>();
    assert!(position::activation_epoch(&position) == 2);
    assert!(position::unlock_epoch(&position) == 3);
    test_scenario::return_to_sender(scenario, position);
    runner.finish();
}

#[test]
fun maximum_term_begins_at_native_activation() {
    let mut runner = setup(1_460);
    let scenario = runner.scenario_mut();
    let position = scenario.take_from_sender<Position>();
    assert!(position::activation_epoch(&position) == 1);
    assert!(position::unlock_epoch(&position) == 1_461);
    test_scenario::return_to_sender(scenario, position);
    runner.finish();
}

#[test, expected_failure(abort_code = 0, location = anemone_savings::position)]
fun one_epoch_above_maximum_rejected() { setup(1_461).finish(); }

#[test, expected_failure(abort_code = 0, location = anemone_savings::position)]
fun extreme_term_rejected_before_staking() { setup(18_446_744_073_709_551_615).finish(); }

#[test, expected_failure(abort_code = 1, location = anemone_savings::position)]
fun below_native_minimum_rejected() {
    let mut runner = test_runner::new().build();
    open_mode(&mut runner, 1, 0, false, 999_999_999);
    runner.finish();
}

#[test]
fun redemption_after_maturity_pays_owner() {
    let mut runner = setup(1);
    advance(&mut runner);
    advance(&mut runner);
    advance(&mut runner);
    redeem(&mut runner);
    runner.set_sender(OWNER);
    let payout = runner.scenario_mut().take_from_sender<Coin<SUI>>();
    assert!(coin::value(&payout) == 10_000_000_000);
    coin::burn_for_testing(payout);
    runner.finish();
}

#[test]
fun custom_term_uses_epochs() {
    let mut runner = setup(7);
    let scenario = runner.scenario_mut();
    let position = scenario.take_from_sender<Position>();
    assert!(position::unlock_epoch(&position) == 8);
    test_scenario::return_to_sender(scenario, position);
    runner.finish();
}

#[test, expected_failure(abort_code = 4, location = anemone_savings::position)]
fun different_stake_child_rejected() {
    let mut runner = setup(1);
    let scenario = runner.scenario_mut();
    let original = scenario.take_from_sender<Position>();
    let wrong_stake_id = position::staked_sui_id(&original);
    test_scenario::return_to_sender(scenario, original);
    let validator = runner.genesis_validator_addresses()[0];
    runner.set_sender(OWNER);
    let sc = runner.scenario_mut();
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::open(&mut system, coin::mint_for_testing<SUI>(2_000_000_000, sc.ctx()),
        validator, 1, 0, &mut pool, false, 1000, 2000, coin::mint_for_testing<SUI>(1_000_000, sc.ctx()), sc.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    runner.set_sender(OWNER);
    advance(&mut runner);
    advance(&mut runner);
    let scenario = runner.scenario_mut();
    let second = scenario.take_from_sender<Position>();
    let receiving = test_scenario::receiving_ticket_by_id<StakedSui>(wrong_stake_id);
    let mut system = scenario.take_shared<SuiSystemState>();
    let mut pool = scenario.take_shared<Pool>();
    position::redeem(&mut system, second, receiving, &mut pool, scenario.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    runner.finish();
}

fun exit_at(flexible: bool, epochs: u64, review: u64) {
    let mut r = test_runner::new().build();
    open_mode(&mut r, 30, 0, flexible, 10_000_000_000);
    let mut i = 0;
    while (i < epochs) { advance(&mut r); i = i + 1 };
    let sc = r.scenario_mut();
    let p = sc.take_from_sender<Position>();
    let ticket = test_scenario::receiving_ticket_by_id<StakedSui>(position::staked_sui_id(&p));
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::exit(&mut system, p, ticket, &mut pool, review, sc.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    r.set_sender(OWNER);
    let payout = r.scenario_mut().take_from_sender<Coin<SUI>>();
    assert!(coin::value(&payout) == 10_000_000_000);
    coin::burn_for_testing(payout);
    r.finish();
}

#[test]
fun pending_flexible_cancellation() { exit_at(true, 0, 0); }

#[test]
fun active_flexible_exit() { exit_at(true, 2, 2); }

#[test, expected_failure(abort_code = 3, location = anemone_savings::position)]
fun strict_cannot_cancel() { exit_at(false, 0, 0); }

#[test, expected_failure(abort_code = 3, location = anemone_savings::position)]
fun strict_cannot_exit() { exit_at(false, 2, 2); }

#[test, expected_failure(abort_code = 6, location = anemone_savings::position)]
fun cancel_cannot_become_exit() { exit_at(true, 1, 0); }

/// Both positions belong to OWNER. Only the exiting ID loses eligibility.
#[test]
fun funded_exit_bonus_vests_and_pays_net() {
    let mut r = setup(30);
    let validator = r.genesis_validator_addresses()[0];
    let sc = r.scenario_mut();
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::open(&mut system, coin::mint_for_testing<SUI>(10_000_000_000, sc.ctx()),
        validator, 30, 0, &mut pool, true, 1000, 2000, coin::mint_for_testing<SUI>(10_000_000, sc.ctx()), sc.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    r.set_sender(OWNER);
    advance(&mut r);
    let opts = r.advance_epoch_opts().computation_charge(100_000);
    balance::destroy_for_testing(r.advance_epoch(option::some(opts)));
    let sc = r.scenario_mut();
    let flex = sc.take_from_sender<Position>();
    let ticket = test_scenario::receiving_ticket_by_id<StakedSui>(position::staked_sui_id(&flex));
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::exit(&mut system, flex, ticket, &mut pool, 2, sc.ctx());
    let (credit, carry, exit_fee, earned) = position::pool_totals(&pool);
    assert!(credit > 0 && carry == 0 && earned == 0);
    let gross = credit + (exit_fee as u64);
    assert!(exit_fee == ((gross / 5) as u128));
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    r.set_sender(OWNER);
    let principal = r.scenario_mut().take_from_sender<Coin<SUI>>();
    assert!(principal.value() == 10_000_000_000);
    coin::burn_for_testing(principal);
    let mut i = 2u64;
    while (i < 31) { advance(&mut r); i = i + 1 };
    redeem(&mut r);
    r.set_sender(OWNER);
    let sc = r.scenario_mut();
    let pool = sc.take_shared<Pool>();
    let (left, unassigned, exit_total, yield_total) = position::pool_totals(&pool);
    assert!(left == 0 && unassigned == 0 && exit_total == exit_fee);
    let net = sc.take_from_sender<Coin<SUI>>();
    let income = net.value() + (yield_total as u64) - 10_000_000_000;
    assert!(income >= credit && yield_total == ((income / 10) as u128));
    coin::burn_for_testing(net);
    test_scenario::return_shared(pool);
    r.finish();
}

#[test, expected_failure(abort_code = 11, location = anemone_savings::position)]
fun flexible_rejects_strict_payment() {
    let mut r = test_runner::new().build();
    let validator = r.genesis_validator_addresses()[0];
    position::setup_pool(r.scenario_mut().ctx());
    r.set_sender(OWNER);
    let sc = r.scenario_mut();
    let mut system = sc.take_shared<SuiSystemState>();
    let mut pool = sc.take_shared<Pool>();
    position::open(&mut system, coin::mint_for_testing<SUI>(1_000_000_000, sc.ctx()),
        validator, 30, 0, &mut pool, true, 1000, 2000,
        coin::mint_for_testing<SUI>(500_000, sc.ctx()), sc.ctx());
    test_scenario::return_shared(pool);
    test_scenario::return_shared(system);
    r.finish();
}

#[test]
fun separate_treasury_paid_at_open() {
    let mut r = test_runner::new().build();
    let treasury = @0xCAFE;
    let mut i = 0;
    while (i < 2) {
        r.set_sender(treasury);
        open_mode(&mut r, 1, 0, i == 1, 1_000_000_001);
        let sc = r.scenario_mut();
        let cd = sc.take_from_sender<Position>();
        assert!(position::principal_mist(&cd) == 1_000_000_001);
        test_scenario::return_to_sender(sc, cd);
        let payment = test_scenario::take_from_address<Coin<SUI>>(sc, treasury);
        assert!(coin::value(&payment) == (if (i == 0) 500_000 else 1_000_000));
        coin::burn_for_testing(payment);
        i = i + 1;
    };
    r.finish();
}
