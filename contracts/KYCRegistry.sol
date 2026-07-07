// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

interface IProjectRegistry {
    function isProject(address account) external view returns (bool);
}

/// @title KYCRegistry
/// @notice Holds the identity-verification status of project creators.
///
/// Creators must pass an off-chain KYC review (identity documents, and where
/// applicable NGO registration papers). Only a hash of that dossier is stored
/// on-chain, so no personal data is published while the platform operator can
/// still hand the full dossier to law enforcement when required.
///
/// Creators proven to be fraudulent are blacklisted and cannot create new
/// projects. The blacklist is only lifted after the terminated project
/// confirms that all misused funds were repaid (restitution).
contract KYCRegistry is AccessControl {
    bytes32 public constant KYC_OFFICER_ROLE = keccak256("KYC_OFFICER_ROLE");

    struct CreatorRecord {
        bool verified;
        bool blacklisted;
        /// keccak256 hash of the off-chain KYC dossier (ID documents, NGO papers)
        bytes32 identityHash;
        /// number of terminated projects that still await full restitution
        uint256 pendingRestitutions;
    }

    mapping(address => CreatorRecord) private _records;

    /// The ProjectFactory; its projects are allowed to blacklist their own
    /// creator on fraud termination and to confirm restitution once repaid.
    IProjectRegistry public projectFactory;

    event CreatorVerified(address indexed creator, bytes32 identityHash);
    event VerificationRevoked(address indexed creator);
    event CreatorBlacklisted(address indexed creator, address indexed reporter, string reason);
    event RestitutionConfirmed(address indexed creator, address indexed project);
    event BlacklistLifted(address indexed creator);
    event ProjectFactorySet(address indexed factory);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(KYC_OFFICER_ROLE, admin);
    }

    modifier onlyOfficerOrProject() {
        require(
            hasRole(KYC_OFFICER_ROLE, msg.sender) ||
                (address(projectFactory) != address(0) && projectFactory.isProject(msg.sender)),
            "KYC: not officer or project"
        );
        _;
    }

    /// @notice Link the project factory (once known). Admin only.
    function setProjectFactory(address factory) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(factory != address(0), "KYC: zero factory");
        projectFactory = IProjectRegistry(factory);
        emit ProjectFactorySet(factory);
    }

    /// @notice Mark a creator as KYC-verified after off-chain review.
    /// @param identityHash keccak256 of the archived identity dossier.
    function verifyCreator(address creator, bytes32 identityHash) external onlyRole(KYC_OFFICER_ROLE) {
        require(creator != address(0), "KYC: zero creator");
        require(identityHash != bytes32(0), "KYC: empty identity hash");
        CreatorRecord storage rec = _records[creator];
        rec.verified = true;
        rec.identityHash = identityHash;
        emit CreatorVerified(creator, identityHash);
    }

    /// @notice Revoke verification (e.g. documents expired or withdrawn).
    function revokeVerification(address creator) external onlyRole(KYC_OFFICER_ROLE) {
        _records[creator].verified = false;
        emit VerificationRevoked(creator);
    }

    /// @notice Blacklist a creator proven to be fraudulent.
    /// Callable by KYC officers or by a project contract terminating for fraud.
    function blacklist(address creator, string calldata reason) external onlyOfficerOrProject {
        CreatorRecord storage rec = _records[creator];
        rec.blacklisted = true;
        rec.pendingRestitutions += 1;
        emit CreatorBlacklisted(creator, msg.sender, reason);
    }

    /// @notice Called by a terminated project once its creator has repaid all
    /// misused funds. When no restitutions remain pending, an officer may lift
    /// the blacklist.
    function confirmRestitution(address creator) external onlyOfficerOrProject {
        CreatorRecord storage rec = _records[creator];
        require(rec.pendingRestitutions > 0, "KYC: nothing pending");
        rec.pendingRestitutions -= 1;
        emit RestitutionConfirmed(creator, msg.sender);
    }

    /// @notice Lift the blacklist. Only possible after every terminated
    /// project of this creator confirmed full restitution.
    function liftBlacklist(address creator) external onlyRole(KYC_OFFICER_ROLE) {
        CreatorRecord storage rec = _records[creator];
        require(rec.blacklisted, "KYC: not blacklisted");
        require(rec.pendingRestitutions == 0, "KYC: restitution pending");
        rec.blacklisted = false;
        emit BlacklistLifted(creator);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function isVerified(address creator) external view returns (bool) {
        return _records[creator].verified;
    }

    function isBlacklisted(address creator) external view returns (bool) {
        return _records[creator].blacklisted;
    }

    /// @notice True when the creator may create a new project.
    function canCreateProject(address creator) external view returns (bool) {
        CreatorRecord storage rec = _records[creator];
        return rec.verified && !rec.blacklisted;
    }

    function identityHashOf(address creator) external view returns (bytes32) {
        return _records[creator].identityHash;
    }

    function pendingRestitutionsOf(address creator) external view returns (uint256) {
        return _records[creator].pendingRestitutions;
    }
}
