# Blockchain Charity Platform

A Kickstarter-style crowdfunding platform for charitable projects, built on EVM-compatible blockchains with **USDC donations**, **mandatory creator KYC**, and fund release **governed entirely by donor votes** — no platform authority, no fees.

> Read the full design in the [whitepaper](docs/WHITEPAPER.md).

## How it works

1. **Anyone can propose a project** — after passing identity verification (KYC). The pitch explains what the money is for, how much is needed, the milestones, the voting window (at least 48 hours), and the creator's own compensation (fixed forever at creation, uncapped but public before anyone donates).
2. **Donors buy a stablecoin (USDC) and donate.** Funds are held in a per-project smart-contract escrow — not in anyone's bank account. Donating grants voting power proportional to the donation, **capped at 20% of the goal per donor** so no whale can control the outcome.
3. **All-or-nothing:** if the funding goal is not reached by the deadline, every donor reclaims 100% of their donation.
4. **Money is released per milestone, by donor vote.** The creator uploads invoices and receipts to IPFS and submits the proof on-chain, which opens a vote. **Donors who don't vote within the window count in favor of the creator**; a milestone is blocked only if more than 50% of the voting power explicitly rejects it.
5. **Budgets can adapt.** If something gets more expensive or unforeseen costs appear, the creator proposes a redistribution of the remaining milestone budgets with supporting documents — approved by the same donor vote.
6. **Every expense is logged on-chain** with its invoice — a permanent, tamper-evident audit trail usable by donors and law enforcement.
7. **Fraud is punished by the donors themselves.** Any donor with at least 1% of the funds can open a termination vote. It passes only with an explicit majority (silence protects the creator). On success: remaining escrow refunded pro-rata, and the creator is **blacklisted until they repay everything they received**.
8. **Reputation follows the creator.** After a project ends, donors rate it (weighted, hard to fake) and the wider community rates it separately and can upload documentation — so next time, people know how this project manager worked.
9. **Everyone can discuss.** Each project has an open comment board — you don't have to be a donor. A third party who knows a cheaper supplier or thinks an expense is unnecessary can say so, and people read the discussion before donating. "Logging in" is signing with your wallet, so every comment is permanently tied to its author.

```mermaid
flowchart TD
    Donor -->|USDC donation| Escrow[CharityProject escrow]
    Creator -->|KYC documents offchain| Platform[Platform KYC officer]
    Platform -->|verifyCreator| Registry[KYCRegistry]
    Creator -->|createProject| Factory[ProjectFactory]
    Factory -->|deploys clone| Escrow
    Creator -->|milestone proof or budget amendment| VoteBox[Donor vote, min 48h window]
    Donor -->|"vote weighted by min(donation, 20% cap)"| VoteBox
    VoteBox -->|"silence approves, majority can reject"| Escrow
    Escrow -->|approved tranche plus salary| Creator
    Donor -->|"terminate proposal (1% stake, explicit majority)"| VoteBox
    Escrow -->|refund if goal missed or fraud| Donor
    Escrow -->|blacklist on donor-voted fraud| Registry
    Donor -->|rating after the end| Reputation[ReputationRegistry]
    Community -->|rating plus documentation| Reputation
```

## Contracts

| Contract | Purpose |
|---|---|
| [`contracts/KYCRegistry.sol`](contracts/KYCRegistry.sol) | Creator verification (only a hash of the identity dossier goes on-chain), scammer blacklist, restitution tracking (repay-in-full to get unbanned) |
| [`contracts/ProjectFactory.sol`](contracts/ProjectFactory.sol) | KYC-gated project creation, parameter validation (48h minimum voting period, milestone shares), cheap EIP-1167 clone deployment, public project registry |
| [`contracts/CharityProject.sol`](contracts/CharityProject.sol) | Per-project escrow and governance: donations, all-or-nothing finalization, donor votes on milestone releases / budget amendments / termination, on-chain expense ledger, refunds, restitution |
| [`contracts/ReputationRegistry.sol`](contracts/ReputationRegistry.sol) | End-of-project reviews: weighted donor ratings, separate community ratings, public documentation archive |
| [`contracts/ProjectComments.sol`](contracts/ProjectComments.sol) | Open, permanent, threaded comment board per project — any wallet may write, donor or not |
| [`contracts/mocks/MockUSDC.sol`](contracts/mocks/MockUSDC.sol) | 6-decimal test stablecoin for local development (real networks use canonical USDC) |

## Governance rules at a glance

| Vote type | Who starts it | Default (nobody votes) | To overturn the default |
|---|---|---|---|
| Milestone release | Creator, with invoice proof | Approved — tranche paid | >50% of voting power rejects |
| Budget amendment | Creator, with reason document | Approved — budget updated | >50% of voting power rejects |
| Termination | Any donor with ≥1% of funds | Dismissed — project continues | >50% of voting power approves |

Every vote runs for the project's voting period (minimum 48 hours) so donors always have time to check the evidence. Voting power equals the donation, capped at 20% of the goal per donor (whale protection — see the whitepaper for the Sybil caveat).

## Taxes and legal status

Creating an NGO is **recommended but not required**. Creators are **personally responsible for declaring and paying all taxes** that apply in their country to what they receive (their salary, and depending on jurisdiction, administered funds). The on-chain ledger — every donation, payout, salary portion, and invoice hash — doubles as bookkeeping evidence. See the whitepaper, sections 4 and 8.

## Quick start

Requires [Node.js](https://nodejs.org/) 18+.

```bash
npm install          # install dependencies
npm run compile      # compile the contracts
npm test             # run the full test suite (46 tests)
```

### Deploy

Local (in-memory) deployment with a mock USDC:

```bash
npx hardhat run scripts/deploy.js
```

Live networks (Sepolia testnet, Polygon) — set environment variables first:

```bash
# PowerShell
$env:SEPOLIA_RPC_URL = "https://..."
$env:DEPLOYER_PRIVATE_KEY = "0x..."
npm run deploy:sepolia
```

Optional variable: `USDC_ADDRESS` (override the stablecoin address).

### Typical flow (after deployment)

```text
1. KYC officer:  registry.verifyCreator(creator, keccak256(dossier))
2. Creator:      factory.createProject(goal, deadline, votingPeriod, salaryBps,
                                       shares, descriptions, ipfsURI)
3. Donors:       usdc.approve(project, amount); project.donate(amount)
4. Anyone:       project.finalizeFundraising()          // Active if goal reached, else Failed
5. Creator:      project.submitMilestoneProof(0, "ipfs://invoices")   // opens the vote
6. Donors:       project.vote(true | false)             // optional: silence = approval
7. Anyone:       project.finalizeVote()                 // after the window: pays or rejects
8. Creator:      project.logExpense(amount, "ipfs://invoice", "what it paid for")
   ... repeat 5-8 for each milestone; proposeAmendment(...) if costs change ...
If fraud:        a donor proposeTermination("ipfs://evidence") -> explicit majority
                 terminates -> donors claimRefund(), creator blacklisted until
                 repayRestitution() covers the full debt.
After the end:   donors reputation.rateAsDonor(project, 1-5, comment)
                 others reputation.rateAsCommunity(project, 1-5, docs)
Anytime:         anyone comments.comment(project, replyTo, "text") -- wallet = login
```

## Frontend (starter dApp)

A working web interface lives in [`frontend/`](frontend/): project browser, donation flow, voting panel, milestone and expense views, ratings, and the comment board. Stack: Vite + React + ethers v6, connecting to any injected wallet (MetaMask etc.) — no API keys or paid services, so anyone can host it.

Run it against a local chain:

```bash
# terminal 1 - local blockchain
npx hardhat node

# terminal 2 - deploy contracts and export ABIs
npx hardhat run scripts/deploy.js --network localhost
node scripts/export-abis.js

# terminal 3 - the site
cd frontend
npm install
npm run dev          # opens on http://localhost:5173
```

To point the site at another network (testnet, L2), edit the addresses and RPC URL in [`frontend/src/config.js`](frontend/src/config.js) — that is the only file a host needs to change. `npm run build` produces a static `dist/` folder deployable on any static host (IPFS included).

## Project structure

```
contracts/            Solidity sources (0.8.24, OpenZeppelin 5)
test/                 Hardhat + ethers + chai test suite
scripts/deploy.js     Deployment script (localhost / Sepolia / Polygon)
scripts/export-abis.js  Copies compiled ABIs into the frontend
frontend/             Starter dApp (Vite + React + ethers)
docs/WHITEPAPER.md    Full whitepaper: governance design, threat model, tax & legal notes
CONTRIBUTING.md       How to help: code, audits, hosting, translations
```

## Contributing and hosting

This platform is meant to be **community-run**. The original author does not have to host it: anyone can deploy the contracts and host the frontend. The AGPL-3.0 license guarantees the openness survives — whoever runs a (modified) instance as a public service is legally required to publish their source code. If you want to help with code, security review, translations, or hosting, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Similar projects worth checking

| Project | What it is | How this repo differs |
|---|---|---|
| [Giveth](https://giveth.io/) | Zero-fee crypto donation platform for verified public-goods projects; its early [MilestoneTracker](https://github.com/Giveth/milestonetracker) pioneered milestone-gated charitable payouts | Giveth uses appointed reviewers; here the donors themselves vote every payout, weighted by donation with whale caps |
| [Endaoment](https://endaoment.org/) | On-chain donor-advised funds granting to 1.8M+ registered nonprofits | Endaoment only pays out to registered charities; here individuals can run projects, accountable via escrow + invoices + donor votes |
| [Gitcoin Grants](https://www.gitcoin.co/) | Quadratic funding rounds for open-source and public goods | Matching-fund model, no per-expense accountability |
| [Juicebox](https://juicebox.money/) | Programmable crowdfunding treasuries (funded ConstitutionDAO) | General-purpose fundraising, no KYC or expense proofs |
| [The Giving Block](https://thegivingblock.com/) | Crypto donation processing for established charities | A payment processor, not an escrow with milestone enforcement |
| Kickstarter | The classic all-or-nothing crowdfunding model this project mirrors | Centralized, fiat, no escrow: funds go to creators with no spending proof |

What is unique here is the combination: permissionless-but-KYC'd project creation, all-or-nothing stablecoin escrow, invoice proof + donor vote required for every payout (with pro-creator defaults so apathy never stalls honest work), votable budget amendments, a blacklist that can only be lifted by repaying all misused funds, and a dual donor/community reputation record per creator.

## Security status

These contracts are **unaudited**. They use OpenZeppelin's audited building blocks (`SafeERC20`, `ReentrancyGuard`, `AccessControl`, `Clones`), but do not deploy to mainnet with real funds without an independent audit and legal review. See the whitepaper's threat-analysis and legal sections.

## License

[GNU AGPL-3.0](LICENSE). Chosen deliberately over a permissive license: AGPL's "network clause" means anyone who runs a modified version of this platform as a service must make their modified source publicly available. The project can be forked, improved, and hosted by anyone — but it can never be turned into a closed, proprietary platform.
