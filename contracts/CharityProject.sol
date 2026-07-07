// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IKYCRegistry {
    function blacklist(address creator, string calldata reason) external;
    function confirmRestitution(address creator) external;
}

/// @title CharityProject
/// @notice Escrow for a single charitable crowdfunding campaign, governed
/// entirely by its donors.
///
/// Lifecycle (Kickstarter model):
///  1. Fundraising  - donors deposit the stablecoin until the deadline.
///  2. Failed       - goal missed: every donor reclaims 100% of their donation.
///  3. Active       - goal reached: funds are released per milestone, gated by
///                    donor votes on the invoice/receipt proof (IPFS) the
///                    creator submits.
///  4. Completed    - all milestones approved.
///  5. Terminated   - donors voted the project fraudulent: remaining escrow is
///                    returned pro-rata, the creator is blacklisted in the
///                    KYCRegistry and stays banned until they repay everything
///                    they already received (restitution).
///
/// Governance rules:
///  - Voting power equals the donation amount, capped per donor at
///    VOTER_CAP_BPS of the goal so no single whale can control the vote.
///  - Every vote runs for `votingPeriod` (fixed at creation, minimum 48h) so
///    donors always have time to inspect the evidence.
///  - Milestone releases and budget amendments are approved BY DEFAULT: a
///    donor who does not vote counts in favor of the creator. They fail only
///    if explicit reject weight exceeds 50% of total voting power.
///  - Termination (fraud) flips the default: it passes only if explicit
///    approval weight exceeds 50% of total voting power.
///
/// A creator salary (compensation for their work) is fixed at creation as a
/// share of each milestone payout and can never be changed afterwards. There
/// is no cap: the salary is public before anyone donates, so donors accept it
/// by donating.
///
/// Deployed as an EIP-1167 minimal-proxy clone by the ProjectFactory.
contract CharityProject is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State {
        Fundraising,
        Failed,
        Active,
        Completed,
        Terminated
    }

    enum MilestoneStatus {
        Pending,
        Submitted,
        Approved,
        Rejected
    }

    enum ProposalKind {
        None,
        MilestoneRelease,
        BudgetAmendment,
        Termination
    }

    struct Milestone {
        /// share of total raised funds released by this milestone, in basis points
        uint16 shareBps;
        MilestoneStatus status;
        /// what this tranche will be spent on
        string description;
        /// IPFS/Arweave URI of invoices & receipts proving the expenses
        string proofURI;
        uint256 amountPaid;
    }

    uint256 public constant BPS_DENOMINATOR = 10_000;
    /// Max voting power per donor: 20% of the goal (whale protection).
    uint256 public constant VOTER_CAP_BPS = 2_000;
    /// Minimum donation stake required to propose a termination: 1% of raised.
    uint256 public constant TERMINATION_STAKE_BPS = 100;

    // ---- immutable-after-initialize configuration ----
    IERC20 public token; // the stablecoin (e.g. USDC)
    IKYCRegistry public kycRegistry;
    address public creator;
    uint256 public goal; // in token units
    uint256 public deadline; // unix timestamp, end of fundraising
    uint256 public votingPeriod; // duration of every donor vote, >= 48h
    uint16 public creatorSalaryBps; // creator compensation share, fixed forever
    uint256 public voterCap; // goal * VOTER_CAP_BPS / 10000
    string public metadataURI; // project description document (IPFS)

    // ---- state ----
    State public state;
    uint256 public totalRaised;
    uint256 public totalVotingPower; // sum of capped donor voting powers
    uint256 public totalPaidOut; // everything already sent to the creator
    uint256 public payoutAllocated; // sum of milestone tranches already released
    uint256 public nextMilestone; // milestones must complete in order

    /// funds available for donor refunds (set on failure/termination, grows
    /// with restitution repayments)
    uint256 public totalRefundFunds;
    /// what the creator still owes back after a fraud termination
    uint256 public fraudDebt;

    Milestone[] private _milestones;
    mapping(address => uint256) public donationOf;
    mapping(address => uint256) public refundClaimedBy;

    // ---- active proposal (at most one at a time) ----
    ProposalKind public proposalKind;
    uint256 public proposalNonce;
    uint256 public voteDeadline;
    uint256 public approveWeight;
    uint256 public rejectWeight;
    string public proposalURI;
    uint16[] private _pendingShares;
    string[] private _pendingDescriptions;
    /// nonce => voter => has voted
    mapping(uint256 => mapping(address => bool)) public hasVotedOn;
    /// anti-griefing: each donor may open at most one termination vote
    mapping(address => bool) public hasProposedTermination;

    bool private _initialized;

    event Initialized(address indexed creator, uint256 goal, uint256 deadline, uint256 votingPeriod, uint16 salaryBps);
    event DonationReceived(address indexed donor, uint256 amount, uint256 totalRaised);
    event FundraisingFinalized(State result, uint256 totalRaised);
    event VoteOpened(uint256 indexed nonce, ProposalKind kind, uint256 indexed milestoneId, uint256 voteDeadline, string dataURI);
    event VoteCast(uint256 indexed nonce, address indexed voter, bool support, uint256 weight);
    event VoteFinalized(uint256 indexed nonce, ProposalKind kind, bool approved, uint256 approveWeight, uint256 rejectWeight);
    event MilestoneProofSubmitted(uint256 indexed milestoneId, string proofURI);
    event MilestonePaid(uint256 indexed milestoneId, uint256 payout, uint256 salaryPortion);
    event MilestoneRejected(uint256 indexed milestoneId);
    event AmendmentApplied(uint256 indexed nonce, uint16[] newShares);
    event ExpenseLogged(address indexed creator, uint256 amount, string invoiceURI, string description);
    event RefundClaimed(address indexed donor, uint256 amount);
    event TerminationProposed(uint256 indexed nonce, address indexed proposer, string reasonURI);
    event TerminatedByDonors(uint256 indexed nonce, string reasonURI, uint256 escrowReturned, uint256 fraudDebt);
    event RestitutionRepaid(address indexed payer, uint256 amount, uint256 remainingDebt);

    modifier onlyCreator() {
        require(msg.sender == creator, "Project: not creator");
        _;
    }

    modifier noActiveVote() {
        require(proposalKind == ProposalKind.None, "Project: vote in progress");
        _;
    }

    /// @notice Clone initializer, called once by the ProjectFactory.
    function initialize(
        address token_,
        address kycRegistry_,
        address creator_,
        uint256 goal_,
        uint256 deadline_,
        uint256 votingPeriod_,
        uint16 creatorSalaryBps_,
        uint16[] calldata milestoneShares,
        string[] calldata milestoneDescriptions,
        string calldata metadataURI_
    ) external {
        require(!_initialized, "Project: already initialized");
        _initialized = true;

        token = IERC20(token_);
        kycRegistry = IKYCRegistry(kycRegistry_);
        creator = creator_;
        goal = goal_;
        deadline = deadline_;
        votingPeriod = votingPeriod_;
        creatorSalaryBps = creatorSalaryBps_;
        voterCap = (goal_ * VOTER_CAP_BPS) / BPS_DENOMINATOR;
        metadataURI = metadataURI_;
        state = State.Fundraising;

        for (uint256 i = 0; i < milestoneShares.length; i++) {
            _milestones.push(
                Milestone({
                    shareBps: milestoneShares[i],
                    status: MilestoneStatus.Pending,
                    description: milestoneDescriptions[i],
                    proofURI: "",
                    amountPaid: 0
                })
            );
        }

        emit Initialized(creator_, goal_, deadline_, votingPeriod_, creatorSalaryBps_);
    }

    // ------------------------------------------------------------------
    // Fundraising
    // ------------------------------------------------------------------

    /// @notice Donate stablecoins to the project. Requires prior ERC20 approval.
    /// Donating also grants voting power (capped at VOTER_CAP_BPS of the goal).
    function donate(uint256 amount) external nonReentrant {
        require(state == State.Fundraising, "Project: not fundraising");
        require(block.timestamp < deadline, "Project: fundraising ended");
        require(amount > 0, "Project: zero amount");

        token.safeTransferFrom(msg.sender, address(this), amount);

        uint256 powerBefore = _cappedPower(donationOf[msg.sender]);
        donationOf[msg.sender] += amount;
        totalVotingPower += _cappedPower(donationOf[msg.sender]) - powerBefore;
        totalRaised += amount;

        emit DonationReceived(msg.sender, amount, totalRaised);
    }

    /// @notice Settle the fundraising phase. Anyone may call.
    /// Succeeds early once the goal is reached, otherwise only after the
    /// deadline (goal missed -> everyone gets refunded).
    function finalizeFundraising() external {
        require(state == State.Fundraising, "Project: not fundraising");

        if (totalRaised >= goal) {
            state = State.Active;
        } else {
            require(block.timestamp >= deadline, "Project: deadline not reached");
            state = State.Failed;
            totalRefundFunds = totalRaised;
        }

        emit FundraisingFinalized(state, totalRaised);
    }

    // ------------------------------------------------------------------
    // Donor voting
    // ------------------------------------------------------------------

    /// @notice Voting power of a donor: donation amount capped at
    /// VOTER_CAP_BPS of the goal, so a whale donating 50%+ cannot control
    /// the outcome alone.
    function votingPowerOf(address donor) public view returns (uint256) {
        return _cappedPower(donationOf[donor]);
    }

    /// @notice Cast a vote on the active proposal. Weight is the donor's
    /// capped voting power. Not voting counts in favor of the creator for
    /// milestone releases and amendments, and against termination.
    function vote(bool support) external {
        require(proposalKind != ProposalKind.None, "Project: no active vote");
        require(block.timestamp < voteDeadline, "Project: voting ended");
        uint256 weight = votingPowerOf(msg.sender);
        require(weight > 0, "Project: not a donor");
        require(!hasVotedOn[proposalNonce][msg.sender], "Project: already voted");

        hasVotedOn[proposalNonce][msg.sender] = true;
        if (support) {
            approveWeight += weight;
        } else {
            rejectWeight += weight;
        }

        emit VoteCast(proposalNonce, msg.sender, support, weight);
    }

    /// @notice Tally the vote after the window closed. Anyone may call.
    /// The window always runs in full so every donor has at least
    /// `votingPeriod` (>= 48h) to inspect the evidence.
    function finalizeVote() external nonReentrant {
        ProposalKind kind = proposalKind;
        require(kind != ProposalKind.None, "Project: no active vote");
        require(block.timestamp >= voteDeadline, "Project: voting not ended");

        bool approved;
        if (kind == ProposalKind.Termination) {
            // acting against the creator needs an explicit majority
            approved = approveWeight * 2 > totalVotingPower;
        } else {
            // silence favors the creator: only an explicit majority rejects
            approved = !(rejectWeight * 2 > totalVotingPower);
        }

        emit VoteFinalized(proposalNonce, kind, approved, approveWeight, rejectWeight);

        string memory dataURI = proposalURI;
        proposalKind = ProposalKind.None;
        proposalURI = "";

        if (kind == ProposalKind.MilestoneRelease) {
            if (approved) {
                _payMilestone();
            } else {
                _milestones[nextMilestone].status = MilestoneStatus.Rejected;
                emit MilestoneRejected(nextMilestone);
            }
        } else if (kind == ProposalKind.BudgetAmendment) {
            if (approved) {
                _applyAmendment();
            }
            delete _pendingShares;
            delete _pendingDescriptions;
        } else if (kind == ProposalKind.Termination) {
            if (approved) {
                _terminate(dataURI);
            }
        }
    }

    function _openVote(ProposalKind kind, uint256 milestoneId, string memory dataURI) private {
        proposalNonce += 1;
        proposalKind = kind;
        voteDeadline = block.timestamp + votingPeriod;
        approveWeight = 0;
        rejectWeight = 0;
        proposalURI = dataURI;

        emit VoteOpened(proposalNonce, kind, milestoneId, voteDeadline, dataURI);
    }

    function _cappedPower(uint256 donation) private view returns (uint256) {
        return donation > voterCap ? voterCap : donation;
    }

    // ------------------------------------------------------------------
    // Milestones & payouts
    // ------------------------------------------------------------------

    /// @notice Creator submits invoices/receipts proving the milestone was
    /// executed as promised; this opens the donor vote. Milestones complete
    /// strictly in order.
    function submitMilestoneProof(uint256 milestoneId, string calldata proofURI)
        external
        onlyCreator
        noActiveVote
    {
        require(state == State.Active, "Project: not active");
        require(milestoneId == nextMilestone, "Project: milestones are sequential");
        require(bytes(proofURI).length > 0, "Project: empty proof");

        Milestone storage m = _milestones[milestoneId];
        require(
            m.status == MilestoneStatus.Pending || m.status == MilestoneStatus.Rejected,
            "Project: wrong milestone status"
        );

        m.status = MilestoneStatus.Submitted;
        m.proofURI = proofURI;

        emit MilestoneProofSubmitted(milestoneId, proofURI);
        _openVote(ProposalKind.MilestoneRelease, milestoneId, proofURI);
    }

    function _payMilestone() private {
        uint256 milestoneId = nextMilestone;
        Milestone storage m = _milestones[milestoneId];

        uint256 payout;
        if (milestoneId == _milestones.length - 1) {
            // last milestone sweeps any rounding dust
            payout = totalRaised - payoutAllocated;
        } else {
            payout = (totalRaised * m.shareBps) / BPS_DENOMINATOR;
        }

        m.status = MilestoneStatus.Approved;
        m.amountPaid = payout;
        payoutAllocated += payout;
        totalPaidOut += payout;
        nextMilestone = milestoneId + 1;

        if (nextMilestone == _milestones.length) {
            state = State.Completed;
        }

        uint256 salaryPortion = (payout * creatorSalaryBps) / BPS_DENOMINATOR;
        token.safeTransfer(creator, payout);

        emit MilestonePaid(milestoneId, payout, salaryPortion);
    }

    // ------------------------------------------------------------------
    // Budget amendments
    // ------------------------------------------------------------------

    /// @notice Costs changed (something got more expensive, unforeseen
    /// expenses)? The creator proposes a redistribution of the REMAINING
    /// (unpaid) milestone budgets, with a document explaining why. Donors
    /// vote; silence approves.
    function proposeAmendment(
        uint16[] calldata newShares,
        string[] calldata newDescriptions,
        string calldata reasonURI
    ) external onlyCreator noActiveVote {
        require(state == State.Active, "Project: not active");
        require(bytes(reasonURI).length > 0, "Project: empty reason");

        uint256 remaining = _milestones.length - nextMilestone;
        require(newShares.length == remaining, "Project: must cover remaining milestones");
        require(newDescriptions.length == remaining, "Project: length mismatch");

        uint256 currentSum;
        uint256 newSum;
        for (uint256 i = 0; i < remaining; i++) {
            require(newShares[i] > 0, "Project: zero share");
            currentSum += _milestones[nextMilestone + i].shareBps;
            newSum += newShares[i];
        }
        require(newSum == currentSum, "Project: remaining budget must be preserved");

        delete _pendingShares;
        delete _pendingDescriptions;
        for (uint256 i = 0; i < remaining; i++) {
            _pendingShares.push(newShares[i]);
            _pendingDescriptions.push(newDescriptions[i]);
        }

        _openVote(ProposalKind.BudgetAmendment, nextMilestone, reasonURI);
    }

    function _applyAmendment() private {
        for (uint256 i = 0; i < _pendingShares.length; i++) {
            Milestone storage m = _milestones[nextMilestone + i];
            m.shareBps = _pendingShares[i];
            m.description = _pendingDescriptions[i];
        }
        emit AmendmentApplied(proposalNonce, _pendingShares);
    }

    // ------------------------------------------------------------------
    // Expense ledger
    // ------------------------------------------------------------------

    /// @notice Permanent on-chain ledger entry for every expense the creator
    /// makes, with the invoice stored on IPFS. Auditable by anyone, including
    /// donors and law enforcement.
    function logExpense(uint256 amount, string calldata invoiceURI, string calldata description)
        external
        onlyCreator
    {
        require(state == State.Active || state == State.Completed, "Project: not in spending phase");
        require(bytes(invoiceURI).length > 0, "Project: empty invoice");

        emit ExpenseLogged(msg.sender, amount, invoiceURI, description);
    }

    // ------------------------------------------------------------------
    // Refunds
    // ------------------------------------------------------------------

    /// @notice Amount the donor can withdraw right now.
    /// After failure: the full donation. After a fraud termination: a
    /// pro-rata share of the remaining escrow plus any restitution repaid so far.
    function refundableOf(address donor) public view returns (uint256) {
        if (state != State.Failed && state != State.Terminated) return 0;
        if (totalRaised == 0) return 0;
        uint256 entitled = (donationOf[donor] * totalRefundFunds) / totalRaised;
        uint256 claimed = refundClaimedBy[donor];
        return entitled > claimed ? entitled - claimed : 0;
    }

    /// @notice Withdraw the refundable amount. Can be called again if more
    /// restitution money arrives later.
    function claimRefund() external nonReentrant {
        uint256 amount = refundableOf(msg.sender);
        require(amount > 0, "Project: nothing to refund");

        refundClaimedBy[msg.sender] += amount;
        token.safeTransfer(msg.sender, amount);

        emit RefundClaimed(msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // Donor-driven termination (fraud / misconduct)
    // ------------------------------------------------------------------

    /// @notice A donor holding at least 1% of the raised funds can put the
    /// project's termination to a vote (e.g. fake invoices, no progress).
    /// While the vote runs no milestone can be paid out. Each donor can open
    /// such a vote only once per project (anti-griefing).
    function proposeTermination(string calldata reasonURI) external noActiveVote {
        require(state == State.Active, "Project: not active");
        require(bytes(reasonURI).length > 0, "Project: empty reason");
        require(
            donationOf[msg.sender] * BPS_DENOMINATOR >= totalRaised * TERMINATION_STAKE_BPS,
            "Project: insufficient stake"
        );
        require(!hasProposedTermination[msg.sender], "Project: already proposed once");

        hasProposedTermination[msg.sender] = true;
        _openVote(ProposalKind.Termination, type(uint256).max, reasonURI);

        emit TerminationProposed(proposalNonce, msg.sender, reasonURI);
    }

    /// Fraud confirmed by donor vote: return the remaining escrow to donors
    /// pro-rata, blacklist the creator, and record the debt (everything
    /// already paid out) that must be repaid before the ban can be lifted.
    function _terminate(string memory reasonURI) private {
        state = State.Terminated;
        uint256 escrowLeft = token.balanceOf(address(this));
        totalRefundFunds = escrowLeft;
        fraudDebt = totalPaidOut;

        kycRegistry.blacklist(creator, reasonURI);
        if (fraudDebt == 0) {
            // nothing was ever paid out, restitution is trivially complete
            kycRegistry.confirmRestitution(creator);
        }

        emit TerminatedByDonors(proposalNonce, reasonURI, escrowLeft, fraudDebt);
    }

    /// @notice Repay misused funds after a fraud termination. Anyone may pay
    /// on the creator's behalf. Repaid money becomes claimable by donors.
    /// Once the full debt is repaid the KYCRegistry is notified, which is the
    /// precondition for lifting the creator's blacklist.
    function repayRestitution(uint256 amount) external nonReentrant {
        require(state == State.Terminated, "Project: not terminated");
        require(fraudDebt > 0, "Project: debt settled");

        uint256 pay = amount > fraudDebt ? fraudDebt : amount;
        token.safeTransferFrom(msg.sender, address(this), pay);
        fraudDebt -= pay;
        totalRefundFunds += pay;

        if (fraudDebt == 0) {
            kycRegistry.confirmRestitution(creator);
        }

        emit RestitutionRepaid(msg.sender, pay, fraudDebt);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function milestoneCount() external view returns (uint256) {
        return _milestones.length;
    }

    function milestone(uint256 id)
        external
        view
        returns (
            uint16 shareBps,
            MilestoneStatus status,
            string memory description,
            string memory proofURI,
            uint256 amountPaid
        )
    {
        Milestone storage m = _milestones[id];
        return (m.shareBps, m.status, m.description, m.proofURI, m.amountPaid);
    }
}
