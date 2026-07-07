import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  getProject,
  getUsdc,
  getComments,
  getReputation,
  fmtUsdc,
  toUsdc,
  fmtDate,
  shortAddr,
  STATE_LABELS,
  MILESTONE_STATUS_LABELS,
  PROPOSAL_KIND_LABELS,
  stateBadgeClass,
} from "../lib/eth.js";

const State = { Fundraising: 0, Failed: 1, Active: 2, Completed: 3, Terminated: 4 };

export default function Project({ wallet }) {
  const { address } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const p = getProject(address);
      const [
        state,
        creator,
        goal,
        raised,
        deadline,
        votingPeriod,
        salaryBps,
        metadataURI,
        milestoneCount,
        nextMilestone,
        proposalKind,
        totalVotingPower,
      ] = await Promise.all([
        p.state(),
        p.creator(),
        p.goal(),
        p.totalRaised(),
        p.deadline(),
        p.votingPeriod(),
        p.creatorSalaryBps(),
        p.metadataURI(),
        p.milestoneCount(),
        p.nextMilestone(),
        p.proposalKind(),
        p.totalVotingPower(),
      ]);

      const milestones = [];
      for (let i = 0n; i < milestoneCount; i++) {
        milestones.push(await p.milestone(i));
      }

      let vote = null;
      if (Number(proposalKind) !== 0) {
        const [voteDeadline, approveWeight, rejectWeight, proposalURI] = await Promise.all([
          p.voteDeadline(),
          p.approveWeight(),
          p.rejectWeight(),
          p.proposalURI(),
        ]);
        vote = { kind: Number(proposalKind), voteDeadline, approveWeight, rejectWeight, proposalURI };
      }

      const [expenseEvents, commentEvents] = await Promise.all([
        p.queryFilter(p.filters.ExpenseLogged()),
        getComments().queryFilter(getComments().filters.CommentPosted(address)),
      ]);

      const rep = getReputation();
      const [donorScore, communityScore] = await Promise.all([
        rep.projectDonorScore(address),
        rep.projectCommunityScore(address),
      ]);

      let refundable = 0n;
      let myDonation = 0n;
      if (wallet.account) {
        [refundable, myDonation] = await Promise.all([
          p.refundableOf(wallet.account),
          p.donationOf(wallet.account),
        ]);
      }

      setData({
        state: Number(state),
        creator,
        goal,
        raised,
        deadline,
        votingPeriod,
        salaryBps,
        metadataURI,
        milestones,
        nextMilestone: Number(nextMilestone),
        vote,
        totalVotingPower,
        expenses: expenseEvents.map((e) => e.args),
        comments: commentEvents.map((e) => e.args),
        donorScore,
        communityScore,
        refundable,
        myDonation,
      });
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [address, wallet.account]);

  useEffect(() => {
    load();
  }, [load]);

  const tx = async (fn) => {
    setBusy(true);
    try {
      const receipt = await fn();
      await receipt.wait();
      await load();
    } catch (e) {
      alert(e.shortMessage ?? e.reason ?? e.message);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="notice warn">Could not load project: {error.shortMessage ?? error.message}</div>;
  if (!data) return <p className="muted">Loading project…</p>;

  const pct = data.goal > 0n ? Number((data.raised * 100n) / data.goal) : 0;
  const isCreator = wallet.account && wallet.account.toLowerCase() === data.creator.toLowerCase();

  return (
    <>
      {/* ---------- overview ---------- */}
      <div className="card">
        <div className="spread">
          <span className={`badge ${stateBadgeClass(data.state)}`}>{STATE_LABELS[data.state]}</span>
          <span className="muted">
            creator <code>{shortAddr(data.creator)}</code>
            {isCreator && " (you)"}
          </span>
        </div>
        <h2 style={{ margin: "12px 0 4px" }}>Project {shortAddr(address)}</h2>
        <p className="muted">
          Pitch document: <a href={ipfsHref(data.metadataURI)}>{data.metadataURI}</a>
        </p>
        <div className="progress">
          <div style={{ width: `${Math.min(pct, 100)}%` }} />
        </div>
        <div className="spread">
          <strong>{fmtUsdc(data.raised)}</strong>
          <span className="muted">of {fmtUsdc(data.goal)} goal</span>
        </div>
        <p className="muted">
          Fundraising ends {fmtDate(data.deadline)} · creator salary {Number(data.salaryBps) / 100}% of every payout ·
          votes stay open {Number(data.votingPeriod) / 3600}h
        </p>
        <ScoreLine label="Donor rating" score={data.donorScore} />
        <ScoreLine label="Community rating" score={data.communityScore} />
      </div>

      {/* ---------- actions ---------- */}
      {data.state === State.Fundraising && <DonateBox project={address} wallet={wallet} busy={busy} tx={tx} data={data} />}
      {data.vote && <VotePanel project={address} wallet={wallet} busy={busy} tx={tx} vote={vote(data)} data={data} />}
      {(data.state === State.Failed || data.state === State.Terminated) && data.refundable > 0n && (
        <div className="card">
          <h3>Refund available</h3>
          <p>You can reclaim {fmtUsdc(data.refundable)}.</p>
          <button disabled={busy} onClick={() => tx(async () => getProject(address, await wallet.getSigner()).claimRefund())}>
            Claim refund
          </button>
        </div>
      )}
      {data.state === State.Active && !data.vote && (
        <CreatorActions project={address} wallet={wallet} busy={busy} tx={tx} data={data} isCreator={isCreator} />
      )}

      {/* ---------- milestones ---------- */}
      <div className="card">
        <h3>Milestones</h3>
        {data.milestones.map((m, i) => (
          <div key={i} className={`milestone ${milestoneClass(m)}`}>
            <div className="spread">
              <strong>
                {i + 1}. {m.description}
              </strong>
              <span className="muted">
                {Number(m.shareBps) / 100}% · {MILESTONE_STATUS_LABELS[Number(m.status)]}
              </span>
            </div>
            {m.proofURI && (
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Invoices: <a href={ipfsHref(m.proofURI)}>{m.proofURI}</a>
                {m.amountPaid > 0n && <> · paid {fmtUsdc(m.amountPaid)}</>}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* ---------- expenses ---------- */}
      <div className="card">
        <h3>Expense ledger</h3>
        {data.expenses.length === 0 ? (
          <p className="muted">No expenses logged yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Amount</th>
                <th>Description</th>
                <th>Invoice</th>
              </tr>
            </thead>
            <tbody>
              {data.expenses.map((e, i) => (
                <tr key={i}>
                  <td>{fmtUsdc(e.amount)}</td>
                  <td>{e.description}</td>
                  <td>
                    <a href={ipfsHref(e.invoiceURI)}>{e.invoiceURI}</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ---------- comments ---------- */}
      <CommentSection project={address} wallet={wallet} busy={busy} tx={tx} comments={data.comments} />
    </>
  );
}

const vote = (data) => data.vote;

function milestoneClass(m) {
  return ["", "undervote", "approved", "rejected"][Number(m.status)];
}

function ipfsHref(uri) {
  return uri.startsWith("ipfs://") ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri;
}

function ScoreLine({ label, score }) {
  const [avg, raters] = [Number(score[0]), Number(score[1])];
  if (raters === 0) return null;
  const stars = "★".repeat(Math.round(avg / 100)) + "☆".repeat(5 - Math.round(avg / 100));
  return (
    <p style={{ margin: "4px 0" }}>
      {label}: <span className="stars">{stars}</span> {(avg / 100).toFixed(2)} ({raters} ratings)
    </p>
  );
}

function DonateBox({ project, wallet, busy, tx, data }) {
  const [amount, setAmount] = useState("");

  const donate = () =>
    tx(async () => {
      const signer = await wallet.getSigner();
      const value = toUsdc(amount);
      const approveTx = await getUsdc(signer).approve(project, value);
      await approveTx.wait();
      return getProject(project, signer).donate(value);
    });

  const finalize = () => tx(async () => getProject(project, await wallet.getSigner()).finalizeFundraising());

  return (
    <div className="card">
      <h3>Donate</h3>
      <p className="muted">
        All-or-nothing: if the goal is missed by the deadline you get 100% back. Donating gives you voting power over
        every payout (capped at 20% of the goal per donor).
        {data.myDonation > 0n && <> You have donated {fmtUsdc(data.myDonation)}.</>}
      </p>
      <div className="row">
        <input
          style={{ maxWidth: 200 }}
          placeholder="Amount (USDC)"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <button disabled={busy || !amount} onClick={donate}>
          Donate
        </button>
        <button className="secondary" disabled={busy} onClick={finalize} title="Activates the project if the goal is reached, or fails it after the deadline">
          Finalize fundraising
        </button>
      </div>
    </div>
  );
}

function VotePanel({ project, wallet, busy, tx, vote, data }) {
  const ended = Date.now() / 1000 >= Number(vote.voteDeadline);
  const total = data.totalVotingPower;
  const pctOf = (w) => (total > 0n ? Number((w * 100n) / total) : 0);

  return (
    <div className="card">
      <h3>Active vote: {PROPOSAL_KIND_LABELS[vote.kind]}</h3>
      <p className="muted">
        Evidence: <a href={ipfsHref(vote.proposalURI)}>{vote.proposalURI}</a>
        <br />
        Voting {ended ? "ended" : "open until"} {fmtDate(vote.voteDeadline)}.{" "}
        {vote.kind === 3
          ? "Termination passes only with an explicit majority - not voting protects the creator."
          : "Not voting counts as approval - an explicit majority is needed to reject."}
      </p>
      <div className="vote-panel">
        <div className="spread">
          <span>
            Approve: <strong>{pctOf(vote.approveWeight)}%</strong> of voting power
          </span>
          <span>
            Reject: <strong>{pctOf(vote.rejectWeight)}%</strong> of voting power
          </span>
        </div>
        <hr className="sep" />
        <div className="row">
          {!ended && (
            <>
              <button disabled={busy} onClick={() => tx(async () => getProject(project, await wallet.getSigner()).vote(true))}>
                Vote approve
              </button>
              <button className="danger" disabled={busy} onClick={() => tx(async () => getProject(project, await wallet.getSigner()).vote(false))}>
                Vote reject
              </button>
            </>
          )}
          {ended && (
            <button disabled={busy} onClick={() => tx(async () => getProject(project, await wallet.getSigner()).finalizeVote())}>
              Finalize vote
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CreatorActions({ project, wallet, busy, tx, data, isCreator }) {
  const [proofURI, setProofURI] = useState("");
  const [reasonURI, setReasonURI] = useState("");

  return (
    <div className="card">
      <h3>Actions</h3>
      {isCreator ? (
        <>
          <p className="muted">
            Submit the invoices for milestone {data.nextMilestone + 1} (IPFS URI). This opens a donor vote.
          </p>
          <div className="row">
            <input
              style={{ maxWidth: 320 }}
              placeholder="ipfs://invoices..."
              value={proofURI}
              onChange={(e) => setProofURI(e.target.value)}
            />
            <button
              disabled={busy || !proofURI}
              onClick={() =>
                tx(async () =>
                  getProject(project, await wallet.getSigner()).submitMilestoneProof(data.nextMilestone, proofURI)
                )
              }
            >
              Submit milestone proof
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            Donors holding at least 1% of the funds can propose terminating the project for misconduct (needs an
            explicit majority of voting power).
          </p>
          <div className="row">
            <input
              style={{ maxWidth: 320 }}
              placeholder="ipfs://evidence..."
              value={reasonURI}
              onChange={(e) => setReasonURI(e.target.value)}
            />
            <button
              className="danger"
              disabled={busy || !reasonURI}
              onClick={() => tx(async () => getProject(project, await wallet.getSigner()).proposeTermination(reasonURI))}
            >
              Propose termination
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function CommentSection({ project, wallet, busy, tx, comments }) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(0n);

  const post = () =>
    tx(async () => {
      const receipt = await getComments(await wallet.getSigner()).comment(project, replyTo, text);
      setText("");
      setReplyTo(0n);
      return receipt;
    });

  return (
    <div className="card">
      <h3>Discussion ({comments.length})</h3>
      <p className="muted">
        Anyone with a wallet can comment — you don't have to be a donor. Know a cheaper supplier? Think an expense is
        unnecessary? Say it here so people can read it before they donate.
      </p>

      {comments.map((c) => (
        <div key={c.id.toString()} className={`comment ${c.replyTo > 0n ? "reply" : ""}`}>
          <div className="spread">
            <span className="author">{shortAddr(c.author)}</span>
            <button className="secondary small" onClick={() => setReplyTo(c.id)}>
              Reply
            </button>
          </div>
          {c.replyTo > 0n && <span className="muted">replying to #{c.replyTo.toString()} · </span>}
          <span className="muted">#{c.id.toString()}</span>
          <p style={{ margin: "6px 0 0" }}>{c.text}</p>
        </div>
      ))}

      <hr className="sep" />
      {replyTo > 0n && (
        <p className="muted">
          Replying to #{replyTo.toString()}{" "}
          <button className="secondary small" onClick={() => setReplyTo(0n)}>
            cancel
          </button>
        </p>
      )}
      <textarea rows={3} placeholder="Write a comment…" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row" style={{ marginTop: 10 }}>
        <button disabled={busy || !text.trim()} onClick={post}>
          Post comment
        </button>
        {!wallet.account && <span className="muted">Connect a wallet to post (that is your login).</span>}
      </div>
    </div>
  );
}
