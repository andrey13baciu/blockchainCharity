const { ethers, network } = require("hardhat");

// Canonical USDC addresses per network. On local networks a MockUSDC is deployed.
const USDC_ADDRESSES = {
  polygon: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  sepolia: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
};

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Deploying to ${network.name} with ${deployer.address}`);

  // 1. Stablecoin
  let usdcAddress = process.env.USDC_ADDRESS || USDC_ADDRESSES[network.name];
  if (!usdcAddress) {
    const usdc = await ethers.deployContract("MockUSDC");
    await usdc.waitForDeployment();
    usdcAddress = await usdc.getAddress();
    console.log(`MockUSDC:               ${usdcAddress}`);
  } else {
    console.log(`Using existing USDC:    ${usdcAddress}`);
  }

  // 2. KYC registry (deployer is the initial admin & KYC officer)
  const registry = await ethers.deployContract("KYCRegistry", [deployer.address]);
  await registry.waitForDeployment();
  console.log(`KYCRegistry:            ${await registry.getAddress()}`);

  // 3. CharityProject implementation (cloned per project, never used directly)
  const implementation = await ethers.deployContract("CharityProject");
  await implementation.waitForDeployment();
  console.log(`CharityProject (impl):  ${await implementation.getAddress()}`);

  // 4. Factory (no arbiter: projects are governed by their donors)
  const factory = await ethers.deployContract("ProjectFactory", [
    await implementation.getAddress(),
    usdcAddress,
    await registry.getAddress(),
  ]);
  await factory.waitForDeployment();
  console.log(`ProjectFactory:         ${await factory.getAddress()}`);

  // 5. Reputation system (donor + community ratings after projects end)
  const reputation = await ethers.deployContract("ReputationRegistry", [await factory.getAddress()]);
  await reputation.waitForDeployment();
  console.log(`ReputationRegistry:     ${await reputation.getAddress()}`);

  // 6. Public comment board (anyone with a wallet, donors not required)
  const comments = await ethers.deployContract("ProjectComments", [await factory.getAddress()]);
  await comments.waitForDeployment();
  console.log(`ProjectComments:        ${await comments.getAddress()}`);

  // 7. Let projects report donor-voted terminations to the registry
  const tx = await registry.setProjectFactory(await factory.getAddress());
  await tx.wait();
  console.log("Registry linked to factory. Deployment complete.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
