// Copies the contract ABIs from the compiled artifacts into the frontend.
// Run after `npx hardhat compile`:  node scripts/export-abis.js
const fs = require("fs");
const path = require("path");

const CONTRACTS = {
  ProjectFactory: "contracts/ProjectFactory.sol/ProjectFactory.json",
  CharityProject: "contracts/CharityProject.sol/CharityProject.json",
  KYCRegistry: "contracts/KYCRegistry.sol/KYCRegistry.json",
  ReputationRegistry: "contracts/ReputationRegistry.sol/ReputationRegistry.json",
  ProjectComments: "contracts/ProjectComments.sol/ProjectComments.json",
  MockUSDC: "contracts/mocks/MockUSDC.sol/MockUSDC.json",
};

const artifactsDir = path.join(__dirname, "..", "artifacts");
const outDir = path.join(__dirname, "..", "frontend", "src", "abi");

fs.mkdirSync(outDir, { recursive: true });

for (const [name, artifactPath] of Object.entries(CONTRACTS)) {
  const artifact = JSON.parse(fs.readFileSync(path.join(artifactsDir, artifactPath), "utf8"));
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(artifact.abi, null, 2));
  console.log(`exported ${name}`);
}

console.log(`ABIs written to ${outDir}`);
