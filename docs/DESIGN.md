# Anemone design guidelines

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Review principal, creation fee and total before gas separately. A failed opening may still cost gas.

Anemone is presented as a product in the Nemo family. The visual baseline is the existing Nemo web frontend in this workspace.

## Brand assets

- Use `web/public/brand/nemo-mark.png` for the white Nemo mark.
- Use `web/public/brand/yield-spheres.png` for the reflective cobalt spheres.
- The header pairs the Nemo wordmark with Anemone and a compact Alpha label. Navigation uses Overview, My positions, Rewards, Recovery, and Protocol.
- Keep the sphere artwork decorative. It must not replace instructions, financial data, or transaction status.

## Tokens

| Token         | Value     | Use                              |
| ------------- | --------- | -------------------------------- |
| Page          | `#050d18` | Midnight navy canvas             |
| Panel         | `#0c1727` | Forms and position cards         |
| Deep panel    | `#081221` | Recessed inputs and code         |
| Border        | `#213047` | Quiet separation and structure   |
| Primary text  | `#eef2fc` | Headings, values, key actions    |
| Muted text    | `#8f9fb8` | Supporting copy                  |
| Accent        | `#93adff` | Highlights and selected controls |
| Cobalt action | `#5276f6` | Primary actions                  |

Tokens live in `web/src/style.css`. Typography uses the local system stack, without a hosted font dependency. Headline scale, tabular asset values, restrained tracking, and thin borders continue Nemo’s existing hierarchy.

## Composition

A horizontal product header leads into two prominent product choices and portfolio metrics. A focused deposit form sits beside a native ownership summary. Position cards show principal, term progress, activation, unlock epoch, object discovery, and the available redemption action.

Use realistic product information. Never add invented APY, balances, TVL, performance charts, audit badges, or settlement guarantees. Demo figures are explicitly marked as sample data.

## Components and states

- Cobalt actions identify the next transaction step. Inactive or locked actions visibly remain unavailable.
- Use text as well as color to distinguish pending activation, locked positions and amounts ready to redeem. A lock status cannot establish ongoing rewards.
- Show the exact amount, estimated maturity, epoch term, fixed owner, validator, commission and network before confirmation. A change to material terms requires a fresh review.
- Validation, wallet prompts, simulation failures, recovery messages, empty states, and date / number formatting are English.
- A Position ID is public. The Recovery tab looks up the position and calls Core directly. Redemption requires maturity and owner authorization.
- State the 1–1,460 active epoch range and that the wait for activation is additional. Block deposits if the date cannot be estimated. For terms of 365 epochs or more require separate confirmation of the wait and loss of liquidity.

## Responsive behavior and accessibility

Desktop uses two equal-width, fully clickable product cards, horizontal metrics, and a two-column transaction area. Tablet and mobile move controls into a readable single-column flow and keep navigation accessible on narrow screens. Keep the page within the viewport. Code samples may scroll within their own container.

Keep form labels associated with inputs, visible focus indicators, semantic button names, keyboard-accessible review dialogs, and text status cues. Respect reduced-motion preferences. Use empty alt text for decorative artwork and render the product name as text.

## Verification

Run `npm run build`, `npm test`, and `npm run test:e2e`. Capture local desktop and mobile renders with `PLAYWRIGHT_CHANNEL=chrome npm run capture:ui`, then inspect the generated images in `docs/screenshots/`. UI checks supplement chain tests. Visual changes must preserve Core authorization, term and settlement rules.
