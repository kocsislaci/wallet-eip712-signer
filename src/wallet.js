// Injected wallet discovery: every EIP-6963 announcement, with the legacy window.ethereum as the
// fallback when no wallet announces itself.

export const LEGACY_WALLET_ID = "legacy";

const announced = new Map(); // uuid -> { info, provider }
const listeners = new Set();

window.addEventListener("eip6963:announceProvider", (e) => {
  const { info, provider } = e.detail ?? {};
  if (!info?.uuid || !provider) return;
  announced.set(info.uuid, { info, provider });
  listeners.forEach((fn) => fn());
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

export const onWalletsChanged = (fn) => listeners.add(fn);

export const listWallets = () => {
  const wallets = [...announced.values()].map(({ info }) => ({ id: info.uuid, name: info.name, rdns: info.rdns ?? "" }));
  if (!wallets.length && window.ethereum) wallets.push({ id: LEGACY_WALLET_ID, name: "window.ethereum", rdns: "" });
  return wallets;
};

export const getProvider = (id) => {
  const provider = id === LEGACY_WALLET_ID ? window.ethereum : announced.get(id)?.provider;
  if (provider) return provider;
  const hint = location.protocol === "file:"
    ? " This page is opened from file://, where wallet extensions do not inject. Serve it with `npm run dev`."
    : " Install a browser wallet and reload.";
  throw new Error("No injected wallet found." + hint);
};
