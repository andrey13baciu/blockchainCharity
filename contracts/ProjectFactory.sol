// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.24;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {CharityProject} from "./CharityProject.sol";

interface IKYCRegistryView {
    function canCreateProject(address creator) external view returns (bool);
}

/// @title ProjectFactory
/// @notice Anyone who passed KYC (and is not blacklisted) can create a
/// charity crowdfunding project. Each project is deployed as a cheap
/// EIP-1167 minimal-proxy clone of the CharityProject implementation and
/// recorded in a public on-chain registry.
///
/// The platform charges no fees and holds no special powers over projects:
/// once created, a project is governed exclusively by its donors.
contract ProjectFactory {
    uint256 public constant BPS_DENOMINATOR = 10_000;
    /// Every donor vote must stay open at least this long, so people have
    /// time to check the evidence and decide.
    uint256 public constant MIN_VOTING_PERIOD = 48 hours;
    uint256 public constant MAX_MILESTONES = 20;

    address public immutable implementation;
    address public immutable stablecoin;
    IKYCRegistryView public immutable kycRegistry;

    address[] public projects;
    mapping(address => bool) public isProject;
    mapping(address => address[]) private _projectsOf;

    event ProjectCreated(
        address indexed project,
        address indexed creator,
        uint256 goal,
        uint256 deadline,
        uint256 votingPeriod,
        uint16 salaryBps,
        string metadataURI
    );

    constructor(address implementation_, address stablecoin_, address kycRegistry_) {
        require(implementation_ != address(0), "Factory: zero implementation");
        require(stablecoin_ != address(0), "Factory: zero stablecoin");
        require(kycRegistry_ != address(0), "Factory: zero registry");

        implementation = implementation_;
        stablecoin = stablecoin_;
        kycRegistry = IKYCRegistryView(kycRegistry_);
    }

    /// @notice Create a new charity project.
    /// @param goal            funding goal in stablecoin units (all-or-nothing)
    /// @param deadline        unix timestamp when fundraising ends
    /// @param votingPeriod    how long every donor vote stays open (>= 48h)
    /// @param creatorSalaryBps creator compensation in basis points of every
    ///                        payout, fixed forever. Uncapped: it is public
    ///                        before anyone donates, donors accept it by donating.
    /// @param milestoneShares share of the raised funds each milestone
    ///                        releases, in basis points, must sum to 10000
    /// @param milestoneDescriptions what each tranche will be spent on
    /// @param metadataURI     IPFS URI of the full project pitch document
    function createProject(
        uint256 goal,
        uint256 deadline,
        uint256 votingPeriod,
        uint16 creatorSalaryBps,
        uint16[] calldata milestoneShares,
        string[] calldata milestoneDescriptions,
        string calldata metadataURI
    ) external returns (address project) {
        require(kycRegistry.canCreateProject(msg.sender), "Factory: creator not eligible");
        require(goal > 0, "Factory: zero goal");
        require(deadline > block.timestamp, "Factory: deadline in the past");
        require(votingPeriod >= MIN_VOTING_PERIOD, "Factory: voting period below 48h");
        require(creatorSalaryBps <= BPS_DENOMINATOR, "Factory: salary above 100%");
        require(milestoneShares.length > 0, "Factory: no milestones");
        require(milestoneShares.length <= MAX_MILESTONES, "Factory: too many milestones");
        require(milestoneShares.length == milestoneDescriptions.length, "Factory: length mismatch");
        require(bytes(metadataURI).length > 0, "Factory: empty metadata");

        uint256 sharesSum;
        for (uint256 i = 0; i < milestoneShares.length; i++) {
            require(milestoneShares[i] > 0, "Factory: zero milestone share");
            sharesSum += milestoneShares[i];
        }
        require(sharesSum == BPS_DENOMINATOR, "Factory: shares must sum to 100%");

        project = Clones.clone(implementation);
        CharityProject(project).initialize(
            stablecoin,
            address(kycRegistry),
            msg.sender,
            goal,
            deadline,
            votingPeriod,
            creatorSalaryBps,
            milestoneShares,
            milestoneDescriptions,
            metadataURI
        );

        projects.push(project);
        isProject[project] = true;
        _projectsOf[msg.sender].push(project);

        emit ProjectCreated(project, msg.sender, goal, deadline, votingPeriod, creatorSalaryBps, metadataURI);
    }

    function projectCount() external view returns (uint256) {
        return projects.length;
    }

    function allProjects() external view returns (address[] memory) {
        return projects;
    }

    function projectsOf(address creator) external view returns (address[] memory) {
        return _projectsOf[creator];
    }
}
