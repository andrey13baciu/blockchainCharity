const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const USDC = (n) => ethers.parseUnits(n.toString(), 6);
const FUNDRAISING_DAYS = 30 * 24 * 60 * 60;
const VOTING_PERIOD = 3 * 24 * 60 * 60; // 3 days
const MIN_VOTING_PERIOD = 48 * 60 * 60;

const GOAL = USDC(1000); // voter cap = 20% of goal = 200 USDC
const SALARY_BPS = 500; // 5%
const MILESTONE_SHARES = [4000, 3500, 2500]; // bps, sum = 10000
const MILESTONE_DESCRIPTIONS = ["Buy building materials", "Hire construction crew", "Furnish and open the shelter"];

// CharityProject.State
const State = { Fundraising: 0, Failed: 1, Active: 2, Completed: 3, Terminated: 4 };
// CharityProject.MilestoneStatus
const MStatus = { Pending: 0, Submitted: 1, Approved: 2, Rejected: 3 };

async function deployPlatformFixture() {
  const [admin, creator, donor1, donor2, donor3, donor4, stranger] = await ethers.getSigners();

  const usdc = await ethers.deployContract("MockUSDC");
  const registry = await ethers.deployContract("KYCRegistry", [admin.address]);
  const implementation = await ethers.deployContract("CharityProject");
  const factory = await ethers.deployContract("ProjectFactory", [
    await implementation.getAddress(),
    await usdc.getAddress(),
    await registry.getAddress(),
  ]);
  await registry.setProjectFactory(await factory.getAddress());
  const reputation = await ethers.deployContract("ReputationRegistry", [await factory.getAddress()]);
  const comments = await ethers.deployContract("ProjectComments", [await factory.getAddress()]);

  // KYC-verify the creator (hash of their off-chain identity dossier)
  const identityHash = ethers.keccak256(ethers.toUtf8Bytes("creator passport + registration papers"));
  await registry.verifyCreator(creator.address, identityHash);

  // fund the donors
  for (const donor of [donor1, donor2, donor3, donor4]) {
    await usdc.mint(donor.address, USDC(10000));
  }
  await usdc.mint(creator.address, USDC(10000)); // for restitution tests

  return {
    admin,
    creator,
    donor1,
    donor2,
    donor3,
    donor4,
    stranger,
    usdc,
    registry,
    implementation,
    factory,
    reputation,
    comments,
    identityHash,
  };
}

async function createProject(factory, creator, overrides = {}) {
  const deadline = overrides.deadline ?? (await time.latest()) + FUNDRAISING_DAYS;
  const tx = await factory
    .connect(creator)
    .createProject(
      overrides.goal ?? GOAL,
      deadline,
      overrides.votingPeriod ?? VOTING_PERIOD,
      overrides.salaryBps ?? SALARY_BPS,
      overrides.shares ?? MILESTONE_SHARES,
      overrides.descriptions ?? MILESTONE_DESCRIPTIONS,
      overrides.metadataURI ?? "ipfs://project-pitch"
    );
  const receipt = await tx.wait();
  const event = receipt.logs.map((l) => factory.interface.parseLog(l)).find((l) => l?.name === "ProjectCreated");
  return ethers.getContractAt("CharityProject", event.args.project);
}

// donor1 gives 500 (whale, power capped at 200), donor2/donor3 give 200
// (power 200 each), donor4 gives 100 (power 100).
// totalRaised = 1000, totalVotingPower = 700.
async function fundToGoal(project, usdc, donors) {
  const amounts = [USDC(500), USDC(200), USDC(200), USDC(100)];
  for (let i = 0; i < donors.length; i++) {
    await usdc.connect(donors[i]).approve(await project.getAddress(), amounts[i]);
    await project.connect(donors[i]).donate(amounts[i]);
  }
  await project.finalizeFundraising();
}

// submit proof and let the vote pass silently (nobody votes = approval)
async function passMilestoneByDefault(project, creator, id) {
  await project.connect(creator).submitMilestoneProof(id, `ipfs://invoices-milestone-${id}`);
  await time.increase(VOTING_PERIOD);
  await project.finalizeVote();
}

describe("KYCRegistry", function () {
  it("only KYC officers can verify creators", async function () {
    const { registry, stranger, identityHash } = await loadFixture(deployPlatformFixture);
    await expect(registry.connect(stranger).verifyCreator(stranger.address, identityHash)).to.be.reverted;
  });

  it("tracks verification and eligibility", async function () {
    const { registry, creator, stranger } = await loadFixture(deployPlatformFixture);
    expect(await registry.isVerified(creator.address)).to.equal(true);
    expect(await registry.canCreateProject(creator.address)).to.equal(true);
    expect(await registry.canCreateProject(stranger.address)).to.equal(false);
  });

  it("officers can blacklist and cannot lift while restitution is pending", async function () {
    const { registry, admin, creator } = await loadFixture(deployPlatformFixture);
    await registry.connect(admin).blacklist(creator.address, "proven scam");
    expect(await registry.isBlacklisted(creator.address)).to.equal(true);
    expect(await registry.canCreateProject(creator.address)).to.equal(false);

    await expect(registry.connect(admin).liftBlacklist(creator.address)).to.be.revertedWith(
      "KYC: restitution pending"
    );

    await registry.connect(admin).confirmRestitution(creator.address);
    await registry.connect(admin).liftBlacklist(creator.address);
    expect(await registry.isBlacklisted(creator.address)).to.equal(false);
    expect(await registry.canCreateProject(creator.address)).to.equal(true);
  });

  it("random accounts cannot blacklist", async function () {
    const { registry, stranger, creator } = await loadFixture(deployPlatformFixture);
    await expect(registry.connect(stranger).blacklist(creator.address, "x")).to.be.revertedWith(
      "KYC: not officer or project"
    );
  });
});

describe("ProjectFactory", function () {
  it("lets a verified creator create a project and registers it", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);

    expect(await factory.projectCount()).to.equal(1n);
    expect(await factory.isProject(await project.getAddress())).to.equal(true);
    expect(await factory.projectsOf(creator.address)).to.deep.equal([await project.getAddress()]);
    expect(await project.creator()).to.equal(creator.address);
    expect(await project.goal()).to.equal(GOAL);
    expect(await project.votingPeriod()).to.equal(VOTING_PERIOD);
    expect(await project.voterCap()).to.equal(USDC(200)); // 20% of goal
    expect(await project.milestoneCount()).to.equal(3n);
  });

  it("rejects unverified creators", async function () {
    const { factory, stranger } = await loadFixture(deployPlatformFixture);
    await expect(createProject(factory, stranger)).to.be.revertedWith("Factory: creator not eligible");
  });

  it("rejects blacklisted creators", async function () {
    const { factory, registry, admin, creator } = await loadFixture(deployPlatformFixture);
    await registry.connect(admin).blacklist(creator.address, "scam");
    await expect(createProject(factory, creator)).to.be.revertedWith("Factory: creator not eligible");
  });

  it("allows any salary the donors can see upfront (no 10% cap anymore)", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator, { salaryBps: 3000 }); // 30%
    expect(await project.creatorSalaryBps()).to.equal(3000);
    await expect(createProject(factory, creator, { salaryBps: 10001 })).to.be.revertedWith(
      "Factory: salary above 100%"
    );
  });

  it("enforces the 48h minimum voting period", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    await expect(createProject(factory, creator, { votingPeriod: MIN_VOTING_PERIOD - 1 })).to.be.revertedWith(
      "Factory: voting period below 48h"
    );
    await createProject(factory, creator, { votingPeriod: MIN_VOTING_PERIOD }); // exactly 48h is fine
  });

  it("requires milestone shares to sum to 100%", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    await expect(
      createProject(factory, creator, { shares: [5000, 4000], descriptions: ["a", "b"] })
    ).to.be.revertedWith("Factory: shares must sum to 100%");
  });

  it("rejects past deadlines", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    await expect(createProject(factory, creator, { deadline: (await time.latest()) - 1 })).to.be.revertedWith(
      "Factory: deadline in the past"
    );
  });

  it("project clones cannot be re-initialized", async function () {
    const { factory, creator, usdc, registry } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    await expect(
      project.initialize(
        await usdc.getAddress(),
        await registry.getAddress(),
        creator.address,
        GOAL,
        (await time.latest()) + 1000,
        VOTING_PERIOD,
        0,
        [10000],
        ["x"],
        "ipfs://x"
      )
    ).to.be.revertedWith("Project: already initialized");
  });
});

describe("CharityProject - fundraising", function () {
  it("accepts donations and tracks amounts and capped voting power", async function () {
    const { factory, creator, usdc, donor1 } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);

    await usdc.connect(donor1).approve(await project.getAddress(), USDC(500));
    await expect(project.connect(donor1).donate(USDC(500)))
      .to.emit(project, "DonationReceived")
      .withArgs(donor1.address, USDC(500), USDC(500));

    expect(await project.donationOf(donor1.address)).to.equal(USDC(500));
    // whale protection: 500 donated but voting power capped at 200 (20% of goal)
    expect(await project.votingPowerOf(donor1.address)).to.equal(USDC(200));
    expect(await project.totalVotingPower()).to.equal(USDC(200));
  });

  it("activates once the goal is reached", async function () {
    const { factory, creator, usdc, donor1, donor2, donor3, donor4 } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    await fundToGoal(project, usdc, [donor1, donor2, donor3, donor4]);
    expect(await project.state()).to.equal(State.Active);
    expect(await project.totalVotingPower()).to.equal(USDC(700));
  });

  it("cannot be finalized as failed before the deadline", async function () {
    const { factory, creator } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    await expect(project.finalizeFundraising()).to.be.revertedWith("Project: deadline not reached");
  });

  it("fails after the deadline when the goal was missed and refunds donors in full", async function () {
    const { factory, creator, usdc, donor1 } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);

    await usdc.connect(donor1).approve(await project.getAddress(), USDC(100));
    await project.connect(donor1).donate(USDC(100));

    await time.increase(FUNDRAISING_DAYS + 1);
    await project.finalizeFundraising();
    expect(await project.state()).to.equal(State.Failed);

    const before = await usdc.balanceOf(donor1.address);
    await expect(project.connect(donor1).claimRefund())
      .to.emit(project, "RefundClaimed")
      .withArgs(donor1.address, USDC(100));
    expect((await usdc.balanceOf(donor1.address)) - before).to.equal(USDC(100));

    await expect(project.connect(donor1).claimRefund()).to.be.revertedWith("Project: nothing to refund");
  });

  it("rejects donations after the deadline", async function () {
    const { factory, creator, usdc, donor1 } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    await time.increase(FUNDRAISING_DAYS + 1);
    await usdc.connect(donor1).approve(await project.getAddress(), USDC(1));
    await expect(project.connect(donor1).donate(USDC(1))).to.be.revertedWith("Project: fundraising ended");
  });
});

describe("CharityProject - milestone voting", function () {
  async function activeProjectFixture() {
    const base = await loadFixture(deployPlatformFixture);
    const project = await createProject(base.factory, base.creator);
    await fundToGoal(project, base.usdc, [base.donor1, base.donor2, base.donor3, base.donor4]);
    return { ...base, project };
  }

  it("approves a milestone by default when nobody votes (silence favors the creator)", async function () {
    const { project, creator, usdc } = await activeProjectFixture();

    await project.connect(creator).submitMilestoneProof(0, "ipfs://invoices-0");
    await time.increase(VOTING_PERIOD);

    const before = await usdc.balanceOf(creator.address);
    // milestone 0: 40% of 1000 = 400 USDC, salary portion 5% of that = 20
    await expect(project.finalizeVote()).to.emit(project, "MilestonePaid").withArgs(0, USDC(400), USDC(20));
    expect((await usdc.balanceOf(creator.address)) - before).to.equal(USDC(400));
  });

  it("cannot finalize before the voting window ends (>= 48h to inspect invoices)", async function () {
    const { project, creator } = await activeProjectFixture();
    await project.connect(creator).submitMilestoneProof(0, "ipfs://invoices-0");
    await expect(project.finalizeVote()).to.be.revertedWith("Project: voting not ended");
  });

  it("an explicit majority of voting power can reject a milestone; creator resubmits", async function () {
    const { project, creator, donor2, donor3, donor4 } = await activeProjectFixture();

    await project.connect(creator).submitMilestoneProof(0, "ipfs://bad-invoices");
    // 200 + 200 + 100 = 500 reject; 500*2 = 1000 > 700 total -> rejected
    await project.connect(donor2).vote(false);
    await project.connect(donor3).vote(false);
    await project.connect(donor4).vote(false);
    await time.increase(VOTING_PERIOD);
    await expect(project.finalizeVote()).to.emit(project, "MilestoneRejected").withArgs(0);

    let m = await project.milestone(0);
    expect(m.status).to.equal(MStatus.Rejected);

    // fix the documentation and pass silently
    await project.connect(creator).submitMilestoneProof(0, "ipfs://fixed-invoices");
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();
    m = await project.milestone(0);
    expect(m.status).to.equal(MStatus.Approved);
    expect(m.proofURI).to.equal("ipfs://fixed-invoices");
  });

  it("whale protection: a 50% donor cannot block a milestone alone", async function () {
    const { project, creator, donor1 } = await activeProjectFixture();

    await project.connect(creator).submitMilestoneProof(0, "ipfs://invoices-0");
    // donor1 gave 500/1000 but their power is capped at 200 of 700 total
    await project.connect(donor1).vote(false);
    await time.increase(VOTING_PERIOD);
    await expect(project.finalizeVote()).to.emit(project, "MilestonePaid");
  });

  it("completes the project after all milestones and empties the escrow", async function () {
    const { project, creator, usdc } = await activeProjectFixture();
    for (let i = 0; i < 3; i++) {
      await passMilestoneByDefault(project, creator, i);
    }
    expect(await project.state()).to.equal(State.Completed);
    expect(await project.totalPaidOut()).to.equal(GOAL);
    expect(await usdc.balanceOf(await project.getAddress())).to.equal(0n);
  });

  it("enforces milestone order and creator-only submission", async function () {
    const { project, creator, stranger } = await activeProjectFixture();
    await expect(project.connect(creator).submitMilestoneProof(1, "ipfs://x")).to.be.revertedWith(
      "Project: milestones are sequential"
    );
    await expect(project.connect(stranger).submitMilestoneProof(0, "ipfs://x")).to.be.revertedWith(
      "Project: not creator"
    );
  });

  it("only donors vote, and only once per proposal", async function () {
    const { project, creator, donor2, stranger } = await activeProjectFixture();
    await project.connect(creator).submitMilestoneProof(0, "ipfs://invoices-0");

    await expect(project.connect(stranger).vote(true)).to.be.revertedWith("Project: not a donor");
    await project.connect(donor2).vote(true);
    await expect(project.connect(donor2).vote(false)).to.be.revertedWith("Project: already voted");

    await time.increase(VOTING_PERIOD);
    await expect(project.connect(donor2).vote(true)).to.be.revertedWith("Project: voting ended");
  });

  it("allows only one vote at a time", async function () {
    const { project, creator, donor2 } = await activeProjectFixture();
    await project.connect(creator).submitMilestoneProof(0, "ipfs://invoices-0");
    await expect(project.connect(donor2).proposeTermination("ipfs://reason")).to.be.revertedWith(
      "Project: vote in progress"
    );
  });

  it("records expenses in the on-chain invoice ledger", async function () {
    const { project, creator } = await activeProjectFixture();
    await expect(project.connect(creator).logExpense(USDC(120), "ipfs://invoice-42", "cement delivery"))
      .to.emit(project, "ExpenseLogged")
      .withArgs(creator.address, USDC(120), "ipfs://invoice-42", "cement delivery");
  });
});

describe("CharityProject - budget amendments", function () {
  async function pastFirstMilestoneFixture() {
    const base = await loadFixture(deployPlatformFixture);
    const project = await createProject(base.factory, base.creator);
    await fundToGoal(project, base.usdc, [base.donor1, base.donor2, base.donor3, base.donor4]);
    await passMilestoneByDefault(project, base.creator, 0); // 400 paid out
    return { ...base, project };
  }

  it("creator can redistribute the remaining budget with silent donor approval", async function () {
    const { project, creator, usdc } = await pastFirstMilestoneFixture();

    // remaining shares are [3500, 2500]; materials got more expensive so the
    // creator moves budget: [2000, 4000] (same 6000 total)
    await project
      .connect(creator)
      .proposeAmendment([2000, 4000], ["Smaller crew", "Extra materials + opening"], "ipfs://price-increase-docs");
    await time.increase(VOTING_PERIOD);
    await expect(project.finalizeVote()).to.emit(project, "AmendmentApplied");

    const m1 = await project.milestone(1);
    expect(m1.shareBps).to.equal(2000);
    expect(m1.description).to.equal("Smaller crew");

    // milestone 1 now pays 20% of 1000 = 200
    await project.connect(creator).submitMilestoneProof(1, "ipfs://invoices-1");
    await time.increase(VOTING_PERIOD);
    const before = await usdc.balanceOf(creator.address);
    await expect(project.finalizeVote()).to.emit(project, "MilestonePaid").withArgs(1, USDC(200), USDC(10));
    expect((await usdc.balanceOf(creator.address)) - before).to.equal(USDC(200));

    // last milestone sweeps the rest: 1000 - 400 - 200 = 400
    await project.connect(creator).submitMilestoneProof(2, "ipfs://invoices-2");
    await time.increase(VOTING_PERIOD);
    await expect(project.finalizeVote()).to.emit(project, "MilestonePaid").withArgs(2, USDC(400), USDC(20));
    expect(await project.state()).to.equal(State.Completed);
  });

  it("cannot change the total remaining budget", async function () {
    const { project, creator } = await pastFirstMilestoneFixture();
    await expect(
      project.connect(creator).proposeAmendment([2000, 5000], ["a", "b"], "ipfs://docs")
    ).to.be.revertedWith("Project: remaining budget must be preserved");
  });

  it("must cover exactly the remaining milestones (paid ones are untouchable)", async function () {
    const { project, creator } = await pastFirstMilestoneFixture();
    await expect(
      project.connect(creator).proposeAmendment([4000, 3500, 2500], ["a", "b", "c"], "ipfs://docs")
    ).to.be.revertedWith("Project: must cover remaining milestones");
  });

  it("donors can reject an amendment with an explicit majority", async function () {
    const { project, creator, donor2, donor3, donor4 } = await pastFirstMilestoneFixture();

    await project.connect(creator).proposeAmendment([2000, 4000], ["a", "b"], "ipfs://docs");
    await project.connect(donor2).vote(false);
    await project.connect(donor3).vote(false);
    await project.connect(donor4).vote(false);
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();

    const m1 = await project.milestone(1);
    expect(m1.shareBps).to.equal(3500); // unchanged
  });
});

describe("CharityProject - donor-driven termination", function () {
  async function pastFirstMilestoneFixture() {
    const base = await loadFixture(deployPlatformFixture);
    const project = await createProject(base.factory, base.creator);
    await fundToGoal(project, base.usdc, [base.donor1, base.donor2, base.donor3, base.donor4]);
    await passMilestoneByDefault(project, base.creator, 0); // 400 paid out
    return { ...base, project };
  }

  it("requires a 1% stake to propose termination", async function () {
    const { project, stranger } = await pastFirstMilestoneFixture();
    await expect(project.connect(stranger).proposeTermination("ipfs://reason")).to.be.revertedWith(
      "Project: insufficient stake"
    );
  });

  it("fails without an explicit majority (silence protects the creator)", async function () {
    const { project, donor2 } = await pastFirstMilestoneFixture();

    await project.connect(donor2).proposeTermination("ipfs://suspicion");
    await project.connect(donor2).vote(true); // 200 of 700 - not a majority
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();

    expect(await project.state()).to.equal(State.Active);
  });

  it("whale protection: a 50% donor cannot terminate alone", async function () {
    const { project, donor1 } = await pastFirstMilestoneFixture();

    await project.connect(donor1).proposeTermination("ipfs://hostile");
    await project.connect(donor1).vote(true); // capped at 200 of 700
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();

    expect(await project.state()).to.equal(State.Active);
  });

  it("terminates with an explicit majority: refunds pro-rata, blacklists, records fraud debt", async function () {
    const { project, creator, registry, usdc, donor1, donor2, donor3, donor4 } = await pastFirstMilestoneFixture();

    await project.connect(donor2).proposeTermination("ipfs://fake-invoices-evidence");
    // 200 + 200 + 100 = 500; 500*2 = 1000 > 700 -> passes
    await project.connect(donor2).vote(true);
    await project.connect(donor3).vote(true);
    await project.connect(donor4).vote(true);
    await time.increase(VOTING_PERIOD);
    await expect(project.finalizeVote()).to.emit(project, "TerminatedByDonors");

    expect(await project.state()).to.equal(State.Terminated);
    expect(await registry.isBlacklisted(creator.address)).to.equal(true);
    expect(await project.fraudDebt()).to.equal(USDC(400)); // what was already paid out

    // 600 USDC left in escrow; donor1 gave 500/1000 -> 300 refundable now
    expect(await project.refundableOf(donor1.address)).to.equal(USDC(300));
    const before = await usdc.balanceOf(donor1.address);
    await project.connect(donor1).claimRefund();
    expect((await usdc.balanceOf(donor1.address)) - before).to.equal(USDC(300));
  });

  it("no milestone can be submitted while a termination vote runs", async function () {
    const { project, creator, donor2 } = await pastFirstMilestoneFixture();
    await project.connect(donor2).proposeTermination("ipfs://suspicion");
    await expect(project.connect(creator).submitMilestoneProof(1, "ipfs://x")).to.be.revertedWith(
      "Project: vote in progress"
    );
  });

  it("each donor can only open one termination vote (anti-griefing)", async function () {
    const { project, donor2 } = await pastFirstMilestoneFixture();
    await project.connect(donor2).proposeTermination("ipfs://first");
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote(); // fails, project stays active
    await expect(project.connect(donor2).proposeTermination("ipfs://again")).to.be.revertedWith(
      "Project: already proposed once"
    );
  });

  it("full restitution unlocks full refunds and allows lifting the blacklist", async function () {
    const { project, creator, admin, registry, usdc, donor1, donor2, donor3, donor4 } =
      await pastFirstMilestoneFixture();

    await project.connect(donor2).proposeTermination("ipfs://evidence");
    await project.connect(donor2).vote(true);
    await project.connect(donor3).vote(true);
    await project.connect(donor4).vote(true);
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();

    await project.connect(donor1).claimRefund(); // 300 before restitution

    await expect(registry.connect(admin).liftBlacklist(creator.address)).to.be.revertedWith(
      "KYC: restitution pending"
    );

    // creator repays the 400 they received
    await usdc.connect(creator).approve(await project.getAddress(), USDC(400));
    await expect(project.connect(creator).repayRestitution(USDC(400)))
      .to.emit(project, "RestitutionRepaid")
      .withArgs(creator.address, USDC(400), 0);

    // now everyone recovers 100%: donor1 500 total (300 already claimed)
    expect(await project.refundableOf(donor1.address)).to.equal(USDC(200));
    await project.connect(donor1).claimRefund();
    await project.connect(donor2).claimRefund();

    await registry.connect(admin).liftBlacklist(creator.address);
    expect(await registry.canCreateProject(creator.address)).to.equal(true);
  });

  it("partial restitution keeps the creator banned", async function () {
    const { project, creator, admin, registry, usdc, donor2, donor3, donor4 } = await pastFirstMilestoneFixture();

    await project.connect(donor2).proposeTermination("ipfs://evidence");
    await project.connect(donor2).vote(true);
    await project.connect(donor3).vote(true);
    await project.connect(donor4).vote(true);
    await time.increase(VOTING_PERIOD);
    await project.finalizeVote();

    await usdc.connect(creator).approve(await project.getAddress(), USDC(100));
    await project.connect(creator).repayRestitution(USDC(100));
    expect(await project.fraudDebt()).to.equal(USDC(300));

    await expect(registry.connect(admin).liftBlacklist(creator.address)).to.be.revertedWith(
      "KYC: restitution pending"
    );
  });
});

describe("ReputationRegistry", function () {
  async function completedProjectFixture() {
    const base = await loadFixture(deployPlatformFixture);
    const project = await createProject(base.factory, base.creator);
    await fundToGoal(project, base.usdc, [base.donor1, base.donor2, base.donor3, base.donor4]);
    for (let i = 0; i < 3; i++) {
      await passMilestoneByDefault(project, base.creator, i);
    }
    return { ...base, project };
  }

  it("cannot rate a project that has not ended", async function () {
    const { factory, creator, reputation, usdc, donor1, donor2, donor3, donor4 } =
      await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    await fundToGoal(project, usdc, [donor1, donor2, donor3, donor4]);
    await expect(
      reputation.connect(donor1).rateAsDonor(await project.getAddress(), 5, "ipfs://comment")
    ).to.be.revertedWith("Reputation: project not ended");
  });

  it("donors rate weighted by capped voting power, once each", async function () {
    const { project, reputation, creator, donor1, donor2, stranger } = await completedProjectFixture();
    const addr = await project.getAddress();

    // donor1: weight 200, score 5; donor2: weight 200, score 3 -> avg 4.00
    await expect(reputation.connect(donor1).rateAsDonor(addr, 5, "ipfs://great-work"))
      .to.emit(reputation, "DonorRated")
      .withArgs(addr, creator.address, donor1.address, 5, USDC(200), "ipfs://great-work");
    await reputation.connect(donor2).rateAsDonor(addr, 3, "ipfs://ok-work");

    let [avg, raters] = await reputation.projectDonorScore(addr);
    expect(avg).to.equal(400); // 4.00 stars
    expect(raters).to.equal(2n);

    [avg, raters] = await reputation.creatorDonorScore(creator.address);
    expect(avg).to.equal(400);

    await expect(reputation.connect(donor1).rateAsDonor(addr, 1, "ipfs://x")).to.be.revertedWith(
      "Reputation: already rated"
    );
    await expect(reputation.connect(stranger).rateAsDonor(addr, 5, "ipfs://x")).to.be.revertedWith(
      "Reputation: not a donor"
    );
  });

  it("community rates separately, unweighted, with documentation", async function () {
    const { project, reputation, creator, donor1, stranger } = await completedProjectFixture();
    const addr = await project.getAddress();

    await expect(reputation.connect(stranger).rateAsCommunity(addr, 4, "ipfs://local-newspaper-article"))
      .to.emit(reputation, "CommunityRated")
      .withArgs(addr, creator.address, stranger.address, 4, "ipfs://local-newspaper-article");

    const [avg, raters] = await reputation.projectCommunityScore(addr);
    expect(avg).to.equal(400);
    expect(raters).to.equal(1n);

    // donor and community scores stay separate
    const [donorAvg] = await reputation.projectDonorScore(addr);
    expect(donorAvg).to.equal(0);

    await expect(reputation.connect(stranger).rateAsCommunity(addr, 1, "ipfs://x")).to.be.revertedWith(
      "Reputation: already rated"
    );
    await expect(reputation.connect(donor1).rateAsCommunity(addr, 5, "ipfs://x")).to.be.revertedWith(
      "Reputation: donors use rateAsDonor"
    );
    await expect(reputation.connect(creator).rateAsCommunity(addr, 5, "ipfs://x")).to.be.revertedWith(
      "Reputation: creator cannot self-rate"
    );
  });

  it("anyone can attach documentation to a project at any stage", async function () {
    const { factory, creator, reputation, stranger } = await loadFixture(deployPlatformFixture);
    const project = await createProject(factory, creator);
    const addr = await project.getAddress();

    await expect(
      reputation.connect(stranger).submitDocumentation(addr, "ipfs://site-photos", "visited the site, no work done")
    )
      .to.emit(reputation, "DocumentationSubmitted")
      .withArgs(addr, stranger.address, "ipfs://site-photos", "visited the site, no work done");

    await expect(
      reputation.connect(stranger).submitDocumentation(stranger.address, "ipfs://x", "y")
    ).to.be.revertedWith("Reputation: unknown project");
  });

  it("rejects out-of-range scores", async function () {
    const { project, reputation, donor1 } = await completedProjectFixture();
    const addr = await project.getAddress();
    await expect(reputation.connect(donor1).rateAsDonor(addr, 0, "ipfs://x")).to.be.revertedWith(
      "Reputation: score must be 1-5"
    );
    await expect(reputation.connect(donor1).rateAsDonor(addr, 6, "ipfs://x")).to.be.revertedWith(
      "Reputation: score must be 1-5"
    );
  });
});

describe("ProjectComments", function () {
  async function projectWithCommentsFixture() {
    const base = await loadFixture(deployPlatformFixture);
    const project = await createProject(base.factory, base.creator);
    return { ...base, project, addr: await project.getAddress() };
  }

  it("anyone with a wallet can comment - donors are not required", async function () {
    const { comments, stranger, addr } = await projectWithCommentsFixture();

    await expect(comments.connect(stranger).comment(addr, 0, "The supplier X sells the same cement 15% cheaper."))
      .to.emit(comments, "CommentPosted")
      .withArgs(addr, 1, stranger.address, 0, "The supplier X sells the same cement 15% cheaper.");

    expect(await comments.commentCountOf(addr)).to.equal(1n);
  });

  it("supports threaded replies", async function () {
    const { comments, creator, stranger, addr } = await projectWithCommentsFixture();

    await comments.connect(stranger).comment(addr, 0, "Is milestone 2 really necessary?");
    await expect(comments.connect(creator).comment(addr, 1, "Yes, the permit requires it - see the pitch doc."))
      .to.emit(comments, "CommentPosted")
      .withArgs(addr, 2, creator.address, 1, "Yes, the permit requires it - see the pitch doc.");
  });

  it("rejects unknown projects, empty text and replies to nonexistent comments", async function () {
    const { comments, stranger, addr } = await projectWithCommentsFixture();

    await expect(comments.connect(stranger).comment(stranger.address, 0, "x")).to.be.revertedWith(
      "Comments: unknown project"
    );
    await expect(comments.connect(stranger).comment(addr, 0, "")).to.be.revertedWith("Comments: empty text");
    await expect(comments.connect(stranger).comment(addr, 5, "reply to nothing")).to.be.revertedWith(
      "Comments: reply to unknown comment"
    );
  });
});
