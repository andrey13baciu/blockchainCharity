// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.24;

interface IProjectFactoryView {
    function isProject(address account) external view returns (bool);
}

interface ICharityProjectView {
    function state() external view returns (uint8);
    function creator() external view returns (address);
    function donationOf(address donor) external view returns (uint256);
    function votingPowerOf(address donor) external view returns (uint256);
}

/// @title ReputationRegistry
/// @notice End-of-project reviews, so future donors know how a project
/// manager worked before giving them money.
///
/// Two clearly separated signals per project and per creator:
///  - DONOR rating: only people who actually donated to that project can
///    rate it (1-5), weighted by their capped voting power. Hard to fake.
///  - COMMUNITY rating: anyone else can rate (1-5) and attach documentation
///    (IPFS URIs: testimonies, press articles, photos). One rating per
///    address, unweighted - an informative but Sybil-prone signal, and
///    labeled as such.
///
/// Anyone may additionally submit documentation about a project at any time
/// (even while it is running), building a public evidence archive.
contract ReputationRegistry {
    // CharityProject.State values relevant here
    uint8 private constant STATE_COMPLETED = 3;
    uint8 private constant STATE_TERMINATED = 4;

    struct DonorScore {
        uint256 weightedSum; // sum of score * voting power
        uint256 weightTotal; // sum of voting powers
        uint256 count; // number of raters
    }

    struct CommunityScore {
        uint256 scoreSum;
        uint256 count;
    }

    IProjectFactoryView public immutable factory;

    mapping(address => DonorScore) private _projectDonorScore;
    mapping(address => DonorScore) private _creatorDonorScore;
    mapping(address => CommunityScore) private _projectCommunityScore;
    mapping(address => CommunityScore) private _creatorCommunityScore;

    mapping(address => mapping(address => bool)) public hasRatedAsDonor;
    mapping(address => mapping(address => bool)) public hasRatedAsCommunity;

    event DonorRated(address indexed project, address indexed creator, address indexed rater, uint8 score, uint256 weight, string commentURI);
    event CommunityRated(address indexed project, address indexed creator, address indexed rater, uint8 score, string docURI);
    event DocumentationSubmitted(address indexed project, address indexed submitter, string docURI, string description);

    constructor(address factory_) {
        require(factory_ != address(0), "Reputation: zero factory");
        factory = IProjectFactoryView(factory_);
    }

    modifier onlyEndedProject(address project) {
        require(factory.isProject(project), "Reputation: unknown project");
        uint8 s = ICharityProjectView(project).state();
        require(s == STATE_COMPLETED || s == STATE_TERMINATED, "Reputation: project not ended");
        _;
    }

    /// @notice Rate a finished project as one of its donors (1-5).
    /// Weighted by the same capped voting power used in project governance.
    function rateAsDonor(address project, uint8 score, string calldata commentURI)
        external
        onlyEndedProject(project)
    {
        require(score >= 1 && score <= 5, "Reputation: score must be 1-5");
        ICharityProjectView p = ICharityProjectView(project);
        require(p.donationOf(msg.sender) > 0, "Reputation: not a donor");
        require(!hasRatedAsDonor[project][msg.sender], "Reputation: already rated");

        hasRatedAsDonor[project][msg.sender] = true;
        uint256 weight = p.votingPowerOf(msg.sender);
        address creator = p.creator();

        _projectDonorScore[project].weightedSum += uint256(score) * weight;
        _projectDonorScore[project].weightTotal += weight;
        _projectDonorScore[project].count += 1;

        _creatorDonorScore[creator].weightedSum += uint256(score) * weight;
        _creatorDonorScore[creator].weightTotal += weight;
        _creatorDonorScore[creator].count += 1;

        emit DonorRated(project, creator, msg.sender, score, weight, commentURI);
    }

    /// @notice Rate a finished project as a community member (1-5), optionally
    /// with documentation. Donors and the creator use their own channels and
    /// are excluded here.
    function rateAsCommunity(address project, uint8 score, string calldata docURI)
        external
        onlyEndedProject(project)
    {
        require(score >= 1 && score <= 5, "Reputation: score must be 1-5");
        ICharityProjectView p = ICharityProjectView(project);
        require(p.donationOf(msg.sender) == 0, "Reputation: donors use rateAsDonor");
        address creator = p.creator();
        require(msg.sender != creator, "Reputation: creator cannot self-rate");
        require(!hasRatedAsCommunity[project][msg.sender], "Reputation: already rated");

        hasRatedAsCommunity[project][msg.sender] = true;

        _projectCommunityScore[project].scoreSum += score;
        _projectCommunityScore[project].count += 1;

        _creatorCommunityScore[creator].scoreSum += score;
        _creatorCommunityScore[creator].count += 1;

        emit CommunityRated(project, creator, msg.sender, score, docURI);
    }

    /// @notice Attach documentation (testimonies, photos, press, invoices) to
    /// any registered project, at any stage. Pure evidence archive: it does
    /// not affect scores.
    function submitDocumentation(address project, string calldata docURI, string calldata description) external {
        require(factory.isProject(project), "Reputation: unknown project");
        require(bytes(docURI).length > 0, "Reputation: empty doc");

        emit DocumentationSubmitted(project, msg.sender, docURI, description);
    }

    // ------------------------------------------------------------------
    // Views (averages are returned multiplied by 100, e.g. 450 = 4.5 stars)
    // ------------------------------------------------------------------

    function projectDonorScore(address project) external view returns (uint256 avgTimes100, uint256 raters) {
        DonorScore storage s = _projectDonorScore[project];
        return (s.weightTotal == 0 ? 0 : (s.weightedSum * 100) / s.weightTotal, s.count);
    }

    function creatorDonorScore(address creator) external view returns (uint256 avgTimes100, uint256 raters) {
        DonorScore storage s = _creatorDonorScore[creator];
        return (s.weightTotal == 0 ? 0 : (s.weightedSum * 100) / s.weightTotal, s.count);
    }

    function projectCommunityScore(address project) external view returns (uint256 avgTimes100, uint256 raters) {
        CommunityScore storage s = _projectCommunityScore[project];
        return (s.count == 0 ? 0 : (s.scoreSum * 100) / s.count, s.count);
    }

    function creatorCommunityScore(address creator) external view returns (uint256 avgTimes100, uint256 raters) {
        CommunityScore storage s = _creatorCommunityScore[creator];
        return (s.count == 0 ? 0 : (s.scoreSum * 100) / s.count, s.count);
    }
}
