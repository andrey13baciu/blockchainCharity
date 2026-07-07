import { Link, Route, Routes } from "react-router-dom";
import { useWallet } from "./lib/useWallet.js";
import { shortAddr } from "./lib/eth.js";
import Home from "./pages/Home.jsx";
import Project from "./pages/Project.jsx";
import CreateProject from "./pages/CreateProject.jsx";

export default function App() {
  const wallet = useWallet();

  return (
    <div className="container">
      <header className="topbar">
        <Link to="/" className="brand">
          Open<span>Charity</span>
        </Link>
        <nav>
          <Link to="/">Projects</Link>
          <Link to="/create">Start a project</Link>
          {wallet.account ? (
            <span className="muted" title={wallet.account}>
              {shortAddr(wallet.account)}
            </span>
          ) : (
            <button className="small" onClick={wallet.connect}>
              Connect wallet
            </button>
          )}
        </nav>
      </header>

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/project/:address" element={<Project wallet={wallet} />} />
        <Route path="/create" element={<CreateProject wallet={wallet} />} />
      </Routes>
    </div>
  );
}
