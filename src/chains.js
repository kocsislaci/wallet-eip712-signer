// Chains the chainId picker offers. currency / rpc / explorer feed wallet_addEthereumChain when
// the wallet does not know the chain yet (error 4902 on wallet_switchEthereumChain).
export const CHAINS = [
  { id: 1, name: "Ethereum", currency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpc: "https://ethereum-rpc.publicnode.com", explorer: "https://etherscan.io" },
  { id: 11155111, name: "Sepolia", currency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 }, rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io" },
  { id: 10, name: "OP Mainnet", currency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpc: "https://mainnet.optimism.io", explorer: "https://optimistic.etherscan.io" },
  { id: 56, name: "BNB Smart Chain", currency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpc: "https://bsc-dataseed.bnbchain.org", explorer: "https://bscscan.com" },
  { id: 137, name: "Polygon", currency: { name: "POL", symbol: "POL", decimals: 18 }, rpc: "https://polygon-rpc.com", explorer: "https://polygonscan.com" },
  { id: 8453, name: "Base", currency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpc: "https://mainnet.base.org", explorer: "https://basescan.org" },
  { id: 42161, name: "Arbitrum One", currency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpc: "https://arb1.arbitrum.io/rpc", explorer: "https://arbiscan.io" },
];

export const chainById = (id) => CHAINS.find((c) => c.id === id);

export const chainLabel = (id) => `${chainById(id)?.name ?? "chain"} (${id})`;

export const toHexChainId = (id) => "0x" + id.toString(16);

export const addChainParams = (chain) => ({
  chainId: toHexChainId(chain.id),
  chainName: chain.name,
  nativeCurrency: chain.currency,
  rpcUrls: [chain.rpc],
  blockExplorerUrls: [chain.explorer],
});
