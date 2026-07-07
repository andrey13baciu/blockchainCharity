import { useCallback, useEffect, useState } from "react";
import { getBrowserProvider } from "./eth.js";

/// Minimal injected-wallet (MetaMask & co.) connection hook.
export function useWallet() {
  const [account, setAccount] = useState(null);

  useEffect(() => {
    if (!window.ethereum) return;
    const onAccounts = (accounts) => setAccount(accounts[0] ?? null);
    window.ethereum.request({ method: "eth_accounts" }).then(onAccounts).catch(() => {});
    window.ethereum.on?.("accountsChanged", onAccounts);
    return () => window.ethereum.removeListener?.("accountsChanged", onAccounts);
  }, []);

  const connect = useCallback(async () => {
    const provider = getBrowserProvider();
    if (!provider) {
      alert("No wallet found. Install MetaMask (or any injected wallet) to interact.");
      return;
    }
    const accounts = await provider.send("eth_requestAccounts", []);
    setAccount(accounts[0] ?? null);
  }, []);

  /// Returns an ethers signer for transactions (connects first if needed).
  const getSigner = useCallback(async () => {
    const provider = getBrowserProvider();
    if (!provider) throw new Error("No wallet installed");
    await provider.send("eth_requestAccounts", []);
    return provider.getSigner();
  }, []);

  return { account, connect, getSigner };
}
