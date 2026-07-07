# Contributing

This project is meant to be built and run by its community. Nobody owns the platform: the contracts are donor-governed, and under the AGPL-3.0 license anyone may host an instance — as long as their version (including modifications) stays publicly available.

## Getting set up

Requires [Node.js](https://nodejs.org/) 18+.

```bash
# contracts
npm install
npm run compile
npm test                      # 46 tests, all must pass

# frontend
node scripts/export-abis.js   # copy ABIs into the frontend
cd frontend
npm install
npm run dev                   # against a local hardhat node (see README)
```

## How to contribute

1. Open an issue describing the bug or feature before writing large changes.
2. Fork, create a feature branch, keep commits focused.
3. Every contract change needs tests. Run `npm test` before opening the PR.
4. Frontend changes must pass `npm run build`.

## Where help is wanted

- **Security review / audit** of the contracts — the highest-value contribution before any mainnet use.
- **Frontend**: indexer or subgraph for faster event history, IPFS upload helper for pitches and invoices, mobile layout, translations.
- **Hosting**: run a public instance (testnet first), document the deployment.
- **KYC integrations**: attestation-based identity providers.
- **Documentation**: translations of the whitepaper and README.

## Code style

- Solidity: 0.8.x, OpenZeppelin building blocks, NatSpec comments on public functions, `require` messages prefixed with the contract name (`"Project: ..."`).
- JavaScript: keep the frontend dependency-light (React, ethers, react-router only); no additional UI frameworks.

## License

By contributing you agree that your contributions are licensed under [AGPL-3.0-only](LICENSE).
