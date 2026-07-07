import { BrowserProvider, Contract, JsonRpcProvider, formatUnits, parseUnits } from "ethers";
import { CONFIG } from "../config.js";
import FactoryAbi from "../abi/ProjectFactory.json";
import ProjectAbi from "../abi/CharityProject.json";
import KycAbi from "../abi/KYCRegistry.json";
import ReputationAbi from "../abi/ReputationRegistry.json";
import CommentsAbi from "../abi/ProjectComments.json";
import UsdcAbi from "../abi/MockUSDC.json";

// Read-only provider: works without any wallet installed.
export const readProvider = new JsonRpcProvider(CONFIG.rpcUrl);

export function getBrowserProvider() {
  if (!window.ethereum) return null;
  return new BrowserProvider(window.ethereum);
}

const contract = (address, abi) => (runner) => new Contract(address, abi, runner ?? readProvider);

export const getFactory = contract(CONFIG.addresses.projectFactory, FactoryAbi);
export const getKyc = contract(CONFIG.addresses.kycRegistry, KycAbi);
export const getReputation = contract(CONFIG.addresses.reputationRegistry, ReputationAbi);
export const getComments = contract(CONFIG.addresses.projectComments, CommentsAbi);
export const getUsdc = contract(CONFIG.addresses.usdc, UsdcAbi);
export const getProject = (address, runner) => new Contract(address, ProjectAbi, runner ?? readProvider);

// ---- formatting helpers ----

export const fmtUsdc = (value) =>
  `${Number(formatUnits(value, CONFIG.stablecoinDecimals)).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })} ${CONFIG.stablecoinSymbol}`;

export const toUsdc = (text) => parseUnits(text || "0", CONFIG.stablecoinDecimals);

export const shortAddr = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const fmtDate = (ts) => new Date(Number(ts) * 1000).toLocaleString();

export const STATE_LABELS = ["Fundraising", "Failed", "Active", "Completed", "Terminated"];
export const MILESTONE_STATUS_LABELS = ["Pending", "Under vote", "Approved", "Rejected"];
export const PROPOSAL_KIND_LABELS = ["None", "Milestone release", "Budget amendment", "Termination"];

export function stateBadgeClass(state) {
  return ["badge-fundraising", "badge-failed", "badge-active", "badge-completed", "badge-terminated"][Number(state)];
}
