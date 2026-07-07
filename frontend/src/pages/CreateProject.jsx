import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getFactory, getKyc, toUsdc } from "../lib/eth.js";

export default function CreateProject({ wallet }) {
  const navigate = useNavigate();
  const [eligible, setEligible] = useState(null);
  const [busy, setBusy] = useState(false);

  const [goal, setGoal] = useState("");
  const [deadline, setDeadline] = useState("");
  const [votingHours, setVotingHours] = useState("72");
  const [salaryPct, setSalaryPct] = useState("5");
  const [metadataURI, setMetadataURI] = useState("");
  const [milestones, setMilestones] = useState([
    { sharePct: "40", description: "" },
    { sharePct: "35", description: "" },
    { sharePct: "25", description: "" },
  ]);

  useEffect(() => {
    if (!wallet.account) return setEligible(null);
    getKyc()
      .canCreateProject(wallet.account)
      .then(setEligible)
      .catch(() => setEligible(null));
  }, [wallet.account]);

  const setMilestone = (i, field, value) =>
    setMilestones(milestones.map((m, j) => (j === i ? { ...m, [field]: value } : m)));

  const sharesSum = milestones.reduce((sum, m) => sum + (parseFloat(m.sharePct) || 0), 0);

  const submit = async () => {
    setBusy(true);
    try {
      const signer = await wallet.getSigner();
      const tx = await getFactory(signer).createProject(
        toUsdc(goal),
        BigInt(Math.floor(new Date(deadline).getTime() / 1000)),
        BigInt(Math.round(parseFloat(votingHours) * 3600)),
        Math.round(parseFloat(salaryPct) * 100),
        milestones.map((m) => Math.round(parseFloat(m.sharePct) * 100)),
        milestones.map((m) => m.description),
        metadataURI
      );
      await tx.wait();
      navigate("/");
    } catch (e) {
      alert(e.shortMessage ?? e.reason ?? e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 680, margin: "0 auto" }}>
      <h2>Start a project</h2>

      {!wallet.account && (
        <div className="notice">
          Connect your wallet first. Creating a project requires KYC verification: the platform's KYC officer must
          verify your identity documents before your address becomes eligible.
        </div>
      )}
      {wallet.account && eligible === false && (
        <div className="notice warn">
          Your address is not eligible yet. Complete the KYC process (identity documents, and NGO registration papers
          if you have them) so a KYC officer can verify you — or check that you are not blacklisted.
        </div>
      )}
      {wallet.account && eligible === true && <div className="notice">Your address is KYC-verified. Good to go.</div>}

      <label>Funding goal (USDC) — all-or-nothing</label>
      <input placeholder="50000" value={goal} onChange={(e) => setGoal(e.target.value)} />

      <label>Fundraising deadline</label>
      <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />

      <label>Voting window for every donor vote (hours, minimum 48)</label>
      <input value={votingHours} onChange={(e) => setVotingHours(e.target.value)} />

      <label>Your salary (% of every payout — public, fixed forever, donors accept it by donating)</label>
      <input value={salaryPct} onChange={(e) => setSalaryPct(e.target.value)} />

      <label>Project pitch document (IPFS URI: what, why, budget breakdown)</label>
      <input placeholder="ipfs://…" value={metadataURI} onChange={(e) => setMetadataURI(e.target.value)} />

      <label>
        Milestones — each releases its share of the funds after invoice proof + donor vote (shares:{" "}
        {sharesSum.toFixed(0)}% / 100%)
      </label>
      {milestones.map((m, i) => (
        <div className="row" key={i} style={{ marginBottom: 8 }}>
          <input
            style={{ maxWidth: 90 }}
            placeholder="%"
            value={m.sharePct}
            onChange={(e) => setMilestone(i, "sharePct", e.target.value)}
          />
          <input
            style={{ flex: 1 }}
            placeholder={`What milestone ${i + 1} pays for`}
            value={m.description}
            onChange={(e) => setMilestone(i, "description", e.target.value)}
          />
          <button
            className="secondary small"
            onClick={() => setMilestones(milestones.filter((_, j) => j !== i))}
            disabled={milestones.length <= 1}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="secondary small" onClick={() => setMilestones([...milestones, { sharePct: "", description: "" }])}>
        + Add milestone
      </button>

      <hr className="sep" />
      <button disabled={busy || !wallet.account || eligible === false || sharesSum !== 100} onClick={submit}>
        Create project
      </button>
      {sharesSum !== 100 && <p className="muted">Milestone shares must sum to exactly 100%.</p>}
    </div>
  );
}
