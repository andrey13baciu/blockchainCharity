import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getFactory, getProject, fmtUsdc, fmtDate, STATE_LABELS, stateBadgeClass } from "../lib/eth.js";

export default function Home() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const addresses = await getFactory().allProjects();
        const items = await Promise.all(
          addresses.map(async (address) => {
            const p = getProject(address);
            const [state, goal, raised, deadline, metadataURI, salaryBps] = await Promise.all([
              p.state(),
              p.goal(),
              p.totalRaised(),
              p.deadline(),
              p.metadataURI(),
              p.creatorSalaryBps(),
            ]);
            return { address, state, goal, raised, deadline, metadataURI, salaryBps };
          })
        );
        if (!cancelled) setProjects(items.reverse()); // newest first
      } catch (e) {
        if (!cancelled) setError(e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <section className="hero">
        <h1>Charity crowdfunding, governed by the donors</h1>
        <p>
          All-or-nothing fundraising in USDC. Money is released per milestone only with invoice proof and a donor
          vote. No fees, no middlemen, every cent traceable on-chain.
        </p>
      </section>

      {error && (
        <div className="notice warn">
          Could not reach the blockchain ({error.shortMessage ?? error.message}). Check the RPC settings in{" "}
          <code>src/config.js</code> and that the contracts are deployed.
        </div>
      )}

      {projects && projects.length === 0 && (
        <div className="card">
          <p className="muted">
            No projects yet. Be the first: <Link to="/create">start a project</Link> (KYC verification required).
          </p>
        </div>
      )}

      <div className="grid">
        {(projects ?? []).map((p) => {
          const pct = p.goal > 0n ? Number((p.raised * 100n) / p.goal) : 0;
          return (
            <Link to={`/project/${p.address}`} key={p.address} className="card" style={{ color: "inherit" }}>
              <div className="spread">
                <span className={`badge ${stateBadgeClass(p.state)}`}>{STATE_LABELS[Number(p.state)]}</span>
                <span className="muted">salary {Number(p.salaryBps) / 100}%</span>
              </div>
              <h3 style={{ margin: "10px 0 4px" }}>{shortName(p.metadataURI)}</h3>
              <div className="progress">
                <div style={{ width: `${Math.min(pct, 100)}%` }} />
              </div>
              <div className="spread">
                <strong>{fmtUsdc(p.raised)}</strong>
                <span className="muted">of {fmtUsdc(p.goal)}</span>
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Fundraising ends {fmtDate(p.deadline)}
              </p>
            </Link>
          );
        })}
      </div>

      {!projects && !error && <p className="muted">Loading projects…</p>}
    </>
  );
}

function shortName(uri) {
  // metadata URIs point at the full pitch document; show something readable
  return uri.replace(/^ipfs:\/\//, "").slice(0, 40) || "Untitled project";
}
