// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.24;

interface IProjectFactoryView {
    function isProject(address account) external view returns (bool);
}

/// @title ProjectComments
/// @notice Public discussion board for every project.
///
/// Anyone with a wallet can comment - being a donor is NOT required. A third
/// party might know a cheaper supplier, or think an expense is unnecessary;
/// future donors can read the whole discussion before giving.
///
/// "Logging in" is simply signing the transaction: every comment is
/// permanently and verifiably tied to the author's address. Comments live in
/// events, so reading them is free and no one can edit or delete them.
contract ProjectComments {
    IProjectFactoryView public immutable factory;

    /// next comment id per project (ids start at 1; replyTo = 0 means top-level)
    mapping(address => uint256) public commentCountOf;

    event CommentPosted(
        address indexed project,
        uint256 indexed id,
        address indexed author,
        uint256 replyTo,
        string text
    );

    constructor(address factory_) {
        require(factory_ != address(0), "Comments: zero factory");
        factory = IProjectFactoryView(factory_);
    }

    /// @notice Post a comment on a project.
    /// @param project the CharityProject being discussed
    /// @param replyTo 0 for a top-level comment, or the id of the comment
    ///                being answered (threads)
    /// @param text    the comment itself
    /// @return id     the id of the new comment
    function comment(address project, uint256 replyTo, string calldata text) external returns (uint256 id) {
        require(factory.isProject(project), "Comments: unknown project");
        require(bytes(text).length > 0, "Comments: empty text");
        require(replyTo <= commentCountOf[project], "Comments: reply to unknown comment");

        id = ++commentCountOf[project];
        emit CommentPosted(project, id, msg.sender, replyTo, text);
    }
}
