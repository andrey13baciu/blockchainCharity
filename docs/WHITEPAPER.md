# Blockchain Charity Platform — Whitepaper

**Transparent, donor-governed charitable crowdfunding on the blockchain**

Version 1.0 — 2026

---

## Abstract

Charitable giving suffers from a trust problem: donors rarely know how their money is spent, fundraising intermediaries take opaque fees, and fraudulent campaigns are discovered only after the money is gone. This paper describes a Kickstarter-style crowdfunding platform for charitable projects built on an EVM-compatible blockchain. Donations are made in a fiat-backed stablecoin (USDC), held in per-project smart-contract escrow, and released to project creators only in milestone tranches — each release decided by a **vote of the donors themselves**, weighted by how much they gave. Donors who do not vote within the voting window (at least 48 hours) are counted in favor of the project owner, so honest creators are never blocked by voter apathy, while an explicit donor majority can stop payouts or terminate a fraudulent project entirely. Creators must pass identity verification (KYC) before launching a project, declare their personal compensation up front (it can never be changed), and creators voted out for fraud are banned from the platform until they repay every unit of currency they received. After a project ends, donors and the wider community rate the creator, building a permanent public track record. The platform itself takes no fees and holds no power over projects: every decision belongs to the donors.

## 1. The problem

1. **Opacity.** Traditional donation platforms transfer money to a campaign owner's bank account with no enforced reporting. Donors cannot verify how funds were used.
2. **Fraud.** Fake medical campaigns, invented disasters, and misappropriated community fundraisers are common. Platforms react after the fact, and banned scammers reappear under new accounts.
3. **All-at-once payouts.** Even honest projects receive the full amount immediately, removing any leverage to ensure the promised work is actually delivered.
4. **Centralized gatekeepers.** Platforms that do police campaigns concentrate power in a company that donors must trust, charge fees, and can censor or freeze projects arbitrarily.
5. **Weak legal recourse.** When fraud happens, victims and police often lack the documentation needed to build a case: who received the money, when, how much, and what they claimed it was for.

## 2. The solution

A decentralized crowdfunding protocol where **donors govern the money they gave**:

### 2.1 Stablecoin escrow

Donors purchase and donate a regulated, fiat-backed stablecoin (USDC). Using a stablecoin removes crypto price volatility from charitable budgets: a project that asks for 50,000 USDC receives purchasing power equivalent to 50,000 US dollars regardless of market conditions. Funds sit in an immutable smart-contract escrow — not in any company's or person's account — until the release conditions coded into the contract are met. The platform charges **no fees**: 100% of every donation belongs to the project (or comes back to the donor).

### 2.2 Kickstarter model: all-or-nothing funding

Each project declares a funding **goal** and a **deadline** at creation.

- If the goal is reached, the project activates and enters the milestone phase.
- If the goal is missed, the contract enters the *Failed* state and **every donor reclaims 100% of their donation** directly from the contract, with no intermediary able to interfere.

### 2.3 Milestone release decided by donor vote

Money is never handed over all at once, and the creator is never forced to pre-finance the work with loans: each milestone tranche is released *up front for its stage* once donors are satisfied with the plan and the previous evidence. At creation the project defines an ordered list of **milestones**, each with a description of what the tranche will pay for and its share of the total. To unlock a tranche the creator must:

1. Upload the supporting documents — invoices, receipts, contracts, photos — to content-addressed storage (IPFS/Arweave), and
2. Submit the document URI on-chain (`submitMilestoneProof`), which automatically opens a donor vote.

**Voting rules** (identical for all vote types):

- **Voting power = donation amount**, capped per donor at 20% of the goal (see 2.4).
- The vote stays open for the project's `votingPeriod`, fixed at creation and **never less than 48 hours**, so donors always have time to examine the invoices and decide.
- **Silence favors the creator**: donors who do not vote are counted as approving. A milestone is rejected only if donors representing **more than 50% of the total voting power explicitly vote against it**.
- If rejected, nothing is paid; the creator fixes the documentation and resubmits.

This implements the principle that donors — not a company, not the creator — control the money, while protecting honest creators from apathy: a project with passive but content donors keeps moving.

### 2.4 Whale protection

A vote weighted purely by donation size invites a takeover: someone could donate just over 50% of the goal and then dictate every outcome — blocking milestones to extort the creator, or terminating the project to pull their money back out. To prevent this, **a single donor's voting power is capped at 20% of the goal** (`VOTER_CAP_BPS`). A donor who gave half of the funds still holds at most a fifth of the vote; overturning the default outcome always requires a genuine coalition of donors.

*Known limitation:* voting power caps cannot stop a determined attacker from splitting funds across many wallets (a Sybil attack), because donors are intentionally anonymous — only creators are KYC-verified. The cap raises the cost and coordination burden of an attack substantially, but donors should treat governance as trust-minimized, not trustless.

### 2.5 Budget amendments: reality changes

Prices rise, quotes expire, unforeseen costs appear. Instead of forcing creators to either lie in their invoices or abandon the plan, the protocol lets the creator **propose an amendment**: a redistribution of the *remaining* (unpaid) milestone budgets with new descriptions and a document explaining the changes. The proposal goes to the same donor vote (silence approves, explicit majority rejects). Already-paid milestones and the total remaining budget cannot be altered — an amendment moves money between future stages, it cannot mint any.

### 2.6 Creator compensation fixed up front — and uncapped

People running charitable projects deserve to be paid for their work. The creator declares a salary as a percentage of raised funds **at project creation**. There is **no cap**: the percentage is public in the project contract before anyone donates, so donors accept it simply by choosing to donate. What matters is that it is **immutable** — it can never be raised after the money starts flowing. It is paid out proportionally with each milestone.

### 2.7 End-of-project reviews: a public track record

Once a project ends (completed or terminated), the `ReputationRegistry` records two clearly separated ratings so future donors know how this project manager worked:

- **Donor rating (1–5)**: only actual donors of that project can rate, weighted by the same capped voting power used in governance. Hard to fake — you must have put money in.
- **Community rating (1–5)**: anyone else may rate and attach documentation (testimonies, press articles, photos as IPFS URIs). Unweighted and labeled as the softer, Sybil-prone signal.

Both are aggregated per project **and per creator**, so a creator's full history follows them to every new campaign. Additionally, **anyone can attach documentation to any project at any stage** — a public evidence archive that donors can consult before voting.

### 2.8 Public comments: the crowd as auditor

Every project has an open, permanent comment board (`ProjectComments`). Anyone with a wallet can write — being a donor is **not** required, because outsiders often add the most value: a contractor who knows a cheaper supplier, a local resident who can confirm whether work is actually happening, someone who thinks a planned expense is unnecessary. "Logging in" is simply signing the transaction, so every comment is verifiably tied to its author's address and can never be edited or deleted. Comments support threaded replies, and prospective donors can read the whole discussion before giving.

## 3. Identity, fraud, and law enforcement

### 3.1 KYC before creating a project

Anyone may donate anonymously, but **creating** a project requires identity verification. The platform operator (or a licensed KYC provider) collects and archives the creator's identity documents off-chain — government ID, proof of address, and organization registration papers where applicable. Only a cryptographic hash of this dossier is written to the `KYCRegistry` contract, so no personal data is published on the public chain (GDPR-compatible), while the hash proves after the fact exactly which dossier was on file.

### 3.2 Donor-driven termination

There is no platform arbiter with special powers. If donors believe the creator is acting fraudulently — fake invoices, no progress, diverted funds — any donor holding **at least 1% of the raised funds** can open a **termination vote**, citing evidence (IPFS URI). Because this vote acts *against* the creator, the default flips: it passes only if donors representing **more than 50% of the total voting power explicitly vote for termination** — silence protects the creator here too. While the vote runs, no milestone can be paid out (an automatic freeze). Each donor may open at most one termination vote per project, preventing griefing by repeated proposals.

If the vote passes:

- the remaining escrow becomes refundable to donors pro-rata, automatically claimable from the contract;
- the creator is **blacklisted** in the `KYCRegistry` and cannot create any project on the platform again;
- the amount already paid out is recorded on-chain as a **fraud debt**.

### 3.3 Restitution: the only way back

A blacklisted creator has exactly one path to rehabilitation: repay the fraud debt in full through the contract's `repayRestitution` function. Repaid money flows straight into the donors' refund pool. Only when the debt reaches zero can a KYC officer lift the ban. Partial repayment keeps the ban in place.

### 3.4 Designed for legal follow-up

The system is deliberately structured so that off-chain justice can work:

- The KYC dossier links the on-chain creator address to a real, verified identity that can be disclosed to police and courts under due process.
- The blockchain provides an immutable, timestamped record of every donation received, every claim made (project pitch, milestone descriptions), every invoice referenced, every vote, and every payout — precisely the evidence trail fraud prosecutions need.
- The community documentation archive preserves third-party evidence (site photos, testimonies) alongside the financial record.

## 4. Taxes and legal status of the creator

**Forming an NGO / nonprofit association is recommended, but not required.** The protocol does not force creators into any legal wrapper — an individual with a verified identity can run a project. With that freedom comes full personal responsibility:

- The creator is **solely responsible for declaring and paying all taxes** that apply in their country to the amounts they receive — at minimum the salary they pay themselves (typically taxable as personal income or self-employment income), and depending on the jurisdiction potentially also the funds they administer for the project. Tax treatment of crowdfunded charitable money varies widely between countries (income tax, VAT on purchased goods and services, gift/donation taxes, social contributions); the creator must obtain local advice.
- The on-chain records — every donation in, every tranche out, every invoice hash, every declared salary payment (`MilestonePaid` events separate the salary portion) — double as the creator's **bookkeeping evidence** for tax authorities.
- An NGO wrapper remains advisable for larger projects: many jurisdictions require registration to solicit donations publicly, an NGO can often receive donations tax-exempt, and it gives authorities and partners a legal counterparty. The platform's KYC process records registration papers when they exist.
- The platform itself moves no money on its own behalf and charges no fees; it is infrastructure, not a financial intermediary. Operators should still verify their local regulatory position (see Section 7).

## 5. Architecture

```
                 KYC dossier (off-chain archive)
   Creator ───────────────────────────────► Platform KYC officer
      │                                          │ verifyCreator(hash)
      │ createProject(...)                       ▼
      ▼                                    ┌──────────────┐
┌───────────────┐   eligibility check      │  KYCRegistry  │
│ ProjectFactory│ ─────────────────────►   │ verify/ban/   │
│  (registry)   │                          │ restitution   │
└──────┬────────┘                          └──────▲───────┘
       │ deploys EIP-1167 clone                   │ blacklist on donor-voted fraud
       ▼                                          │
┌────────────────────┐  donate + vote      ┌──────┴───────┐
│   CharityProject   │ ◄────────────────── │    Donors     │
│  escrow: goal,     │  claimRefund        └──────────────┘
│  milestones, votes,│ ──────────────────►
│  invoices, refunds │  tranche + salary   ┌──────────────┐
│                    │ ──────────────────► │   Creator     │
└────────────────────┘                     └──────────────┘
         after the project ends
┌────────────────────┐
│ ReputationRegistry │ ◄── donor ratings (weighted) + community ratings & documentation
└────────────────────┘
```

### 5.1 Contracts

| Contract | Responsibility |
|---|---|
| `KYCRegistry` | Verification status, identity-dossier hashes, blacklist, restitution tracking |
| `ProjectFactory` | Validates parameters (48h minimum voting period, milestone shares), deploys one escrow clone per project, public project registry |
| `CharityProject` | Escrow and governance: donations, all-or-nothing finalization, donor votes on milestone releases / budget amendments / termination, expense ledger, refunds, restitution |
| `ReputationRegistry` | End-of-project donor and community ratings, per-creator track record, public documentation archive |
| `ProjectComments` | Open, permanent, threaded comment board per project — any wallet may write, donor or not |

### 5.2 Project lifecycle

`Fundraising → Failed` (goal missed; full refunds) or
`Fundraising → Active → Completed` (all milestones approved by donor votes), with
`Active → Terminated` (donor majority voted fraud; pro-rata refunds + blacklist + fraud debt).

### 5.3 Vote outcomes at a glance

| Vote type | Who starts it | Default (nobody votes) | To overturn the default |
|---|---|---|---|
| Milestone release | Creator (with invoice proof) | **Approved** — tranche paid | >50% of voting power rejects |
| Budget amendment | Creator (with reason document) | **Approved** — budget updated | >50% of voting power rejects |
| Termination | Any donor with ≥1% of funds | **Dismissed** — project continues | >50% of voting power approves |

### 5.4 Key design decisions

- **Stablecoin, not a native token.** The platform issues no token of its own; donations use an existing regulated stablecoin. This avoids securities-law exposure, speculation, and volatility.
- **No platform authority.** After creation, no address holds special power over a project — not even the factory deployer. Governance is exclusively donor voting.
- **Default-approve with a mandatory ≥48h window** balances donor control with creator viability: engaged donors have real power; disengaged donors do not paralyze the project.
- **Minimal-proxy clones (EIP-1167)** keep the cost of creating a project low (a few cents on an L2 such as Polygon or Base).
- **Escrow per project**, not a pooled treasury: a compromise of one project can never touch another project's funds.
- **Events as the reporting layer.** Donations, invoices, votes, payouts, amendments, and terminations are all events — any block explorer or indexer reconstructs a project's complete history without trusting the platform's website.
- **The last milestone sweeps rounding dust**, guaranteeing the contract is emptied exactly when a project completes.

## 6. Roles and trust model

| Role | Powers | Trust assumption |
|---|---|---|
| Donor | donate, vote (capped weight), propose termination (≥1% stake), claim refunds, rate after the end | none — trustless within Sybil limits |
| Creator | create project (if KYC'd), submit milestone proofs, propose amendments, log expenses, repay restitution | verified identity; economically accountable; controls nothing unilaterally |
| KYC officer | verify/revoke identities, lift bans after full restitution | trusted for identity handling only; cannot touch funds |
| Community | comment on any project, rate ended projects, submit documentation | untrusted; informational signal only |

## 7. Threat analysis

| Threat | Mitigation |
|---|---|
| Fake project, creator disappears | All-or-nothing escrow + milestone votes: an inactive creator unlocks nothing; donors vote termination and reclaim the remaining escrow |
| Forged invoices | ≥48h donor review window; tamper-evident IPFS storage; community documentation archive; termination vote + blacklist + fraud debt when discovered |
| Serial scammers with new wallets | Project creation requires KYC; a new wallet without a verified identity cannot create projects |
| Creator inflates own pay | Salary share fixed at creation and publicly visible before anyone donates; changing it is impossible |
| Whale donates 50%+ to control votes | Per-donor voting power capped at 20% of the goal; termination additionally needs an explicit majority |
| Whale splits into many wallets (Sybil) | Not fully preventable for anonymous donors; cap raises attack cost; documented as a known limitation |
| Griefing by repeated termination votes | 1% donation stake required; one termination proposal per donor per project; payouts resume if the vote fails |
| Creator blocks termination by keeping votes busy | Donors can reject the running milestone vote, then open the termination vote |
| Voter apathy stalls honest projects | Default-approve: silence counts for the creator |
| Reentrancy / token attacks | OpenZeppelin `ReentrancyGuard` and `SafeERC20`; checks-effects-interactions ordering |
| Personal data leakage | Only document hashes on-chain; dossiers stored off-chain under data-protection law |

## 8. Legal considerations

This protocol is infrastructure, not legal advice. Platform operators should:

1. **Follow AML/KYC regulation** for creator onboarding (in the EU: AMLR/AMLD; elsewhere: local equivalents), retaining dossiers for the legally mandated period so they can be disclosed to law enforcement under due process.
2. **Publish clear terms of service** stating that creators bear full tax responsibility in their own countries (Section 4), that fraud will be reported to the police, and that the on-chain record will be provided as evidence.
3. **Consider stablecoin regulation** (e.g. MiCA in the EU) when choosing which stablecoin to support.
4. Creators should consider an NGO wrapper for larger campaigns (Section 4) — recommended, never required.

## 9. Roadmap

- **v1 (this repository):** core contracts with full donor governance — KYC registry, factory, escrow with milestones and invoices, donation-weighted voting with whale caps and default-approve, budget amendments, donor-driven termination, uncapped transparent salary, reputation registry with donor and community ratings, public comment board, zero platform fees — plus a starter web dApp (project browser, donation, voting, comments).
- **v2:** production dApp polish (indexer/subgraph for fast history, IPFS pinning helpers, notifications); fiat on-ramp so donors can pay by card and donate USDC without touching an exchange.
- **v3:** attestation-based KYC (on-chain verifiable credentials) so multiple independent KYC providers can vouch for creators; optional donor identity attestations to harden voting against Sybil attacks; cross-chain deployments.

## 10. Related work

- **Giveth** — zero-fee crypto donation platform; its early *MilestoneTracker* contract pioneered milestone-gated charitable payouts (reviewer-based, not donor-voted).
- **Endaoment** — on-chain donor-advised funds granting to 1.8M+ registered nonprofits; strong compliance focus.
- **Gitcoin Grants** — quadratic funding for public goods.
- **Juicebox** — programmable crowdfunding treasuries.
- **The Giving Block** — crypto donation processing for registered charities.

This project differs by combining: permissionless project creation (anyone, not only registered charities), mandatory creator KYC, invoice-level expense proof, donation-weighted donor governance with whale caps and pro-creator defaults, an on-chain fraud-debt/restitution mechanism, all-or-nothing Kickstarter mechanics, and a dual donor/community reputation system.

## 11. Disclaimer

The contracts in this repository are unaudited reference implementations. Do not deploy them to mainnet with real funds before an independent security audit and legal review in your jurisdiction.
