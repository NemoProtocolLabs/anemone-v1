/// Deliberate compile failure: Position must never satisfy `store`.
module invalid_transfer::attack;
use anemone_savings::position::Position;
public fun transfer_locked(position: Position, recipient: address) {
    sui::transfer::public_transfer(position, recipient);
}
