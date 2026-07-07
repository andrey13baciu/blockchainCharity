// -------------------------------------------------------------------------
// The single place a host edits to point the site at a deployment.
// The default addresses match `npx hardhat node` + `npm run deploy:localhost`
// (deterministic for the first deployments of a fresh local node).
// -------------------------------------------------------------------------
export const CONFIG = {
  chainId: 31337,
  chainName: "Hardhat (local)",
  rpcUrl: "http://127.0.0.1:8545",
  addresses: {
    usdc: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    kycRegistry: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    projectFactory: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    reputationRegistry: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
    projectComments: "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707",
  },
  stablecoinSymbol: "USDC",
  stablecoinDecimals: 6,
};
