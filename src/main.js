import { CHAINS, addChainParams, chainById, chainLabel, toHexChainId } from "./chains.js";
import {
  checkTypes, domainType, fillPlaceholders, findPlaceholder, getPath, isAtomicType, parseTypedData, splitSignature,
} from "./eip712.js";
import { PRESET_ID, loadPreset } from "./preset.js";
import { getProvider, listWallets, onWalletsChanged } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const setStatus = (el, text, cls) => { el.textContent = text; el.className = cls || "muted"; };
const EMPTY = "—";
const STORAGE = { template: "eip712-signer:template", wallet: "eip712-signer:wallet" };

// ---- templates ------------------------------------------------------------

// templates/*.json ship with the repo; templates/local/*.json are gitignored, for private or
// project-specific templates. The preset (URL query / .env) builds on one of them.
const fileTemplates = Object.entries(import.meta.glob("../templates/**/*.json", { eager: true, import: "default" }))
  .map(([path, t]) => ({ ...t, id: path.replace(/^\.\.\/templates\//, "") }))
  .sort((a, b) => a.name.localeCompare(b.name));
const { preset, error: presetError } = loadPreset(fileTemplates);
const templates = preset ? [preset, ...fileTemplates] : fileTemplates;

let activeTemplate = null;

const renderTemplateSelect = () => {
  const groups = [
    ["Preset (URL query / .env)", preset ? [preset] : []],
    ["Built-in", fileTemplates.filter((t) => !t.id.startsWith("local/"))],
    ["Local (templates/local/)", fileTemplates.filter((t) => t.id.startsWith("local/"))],
  ];
  const select = $("template");
  select.replaceChildren(new Option("— none (keep the form as it is) —", ""));
  for (const [label, items] of groups) {
    if (!items.length) continue;
    const group = document.createElement("optgroup");
    group.label = label;
    items.forEach((t) => group.append(new Option(t.name, t.id)));
    select.append(group);
  }
  // A configured preset wins over the template remembered from the last visit.
  const saved = localStorage.getItem(STORAGE.template);
  const remembered = templates.some((t) => t.id === saved) ? saved : (templates[0]?.id ?? "");
  select.value = preset ? PRESET_ID : remembered;
};

const applyTemplate = (t) => {
  activeTemplate = t;
  setStatus($("templateDescription"), t?.description ?? "");
  if (!t) return;
  const { types = {}, primaryType, domain = {}, message = {} } = t.typedData;
  $("domainName").value = domain.name ?? "";
  $("domainVersion").value = domain.version ?? "";
  $("domainContract").value = domain.verifyingContract ?? "";
  $("domainSalt").value = domain.salt ?? "";
  if (!("chainId" in domain)) setChainSelect(null);
  else if (Number.isSafeInteger(Number(domain.chainId))) setChainSelect(Number(domain.chainId));
  const { EIP712Domain, ...structs } = types;
  $("types").value = JSON.stringify(structs, null, 2);
  renderPrimaryTypes(primaryType);
  renderFields(message);
  $("typed").value = "";
  setStatus($("typedStatus"), "");
  clearResult();
};

$("template").onchange = () => {
  localStorage.setItem(STORAGE.template, $("template").value);
  applyTemplate(templates.find((t) => t.id === $("template").value) ?? null);
};

// ---- wallet ---------------------------------------------------------------

let provider = null;
let account = null;
let walletChainId = null;

const renderWalletSelect = () => {
  const select = $("walletSelect");
  const current = select.value;
  const wallets = listWallets();
  if (!wallets.length) {
    select.replaceChildren(new Option("No injected wallet detected", ""));
    return;
  }
  select.replaceChildren(...wallets.map((w) => {
    const option = new Option(w.name, w.id);
    option.dataset.rdns = w.rdns;
    return option;
  }));
  const saved = localStorage.getItem(STORAGE.wallet);
  const preferred = wallets.find((w) => w.id === current) ?? wallets.find((w) => w.rdns && w.rdns === saved) ?? wallets[0];
  select.value = preferred.id;
};

const renderWallet = () => {
  if (!account) setStatus($("wallet"), "Not connected.");
  else setStatus($("wallet"), `Account ${account} on ${chainLabel(walletChainId)}`, "ok");
  checkChainMismatch();
};

const refreshChain = async () => {
  walletChainId = parseInt(await provider.request({ method: "eth_chainId" }), 16);
};

const onAccountsChanged = (accounts) => { account = accounts[0] ?? null; renderWallet(); };
const onChainChanged = (hex) => { walletChainId = parseInt(hex, 16); renderWallet(); };

const disconnect = () => {
  provider?.removeListener?.("accountsChanged", onAccountsChanged);
  provider?.removeListener?.("chainChanged", onChainChanged);
  provider = null;
  account = null;
  walletChainId = null;
};

$("walletSelect").onchange = () => {
  localStorage.setItem(STORAGE.wallet, $("walletSelect").selectedOptions[0]?.dataset.rdns ?? "");
  disconnect();
  renderWallet();
};

$("connect").onclick = async () => {
  try {
    const next = getProvider($("walletSelect").value);
    const accounts = await next.request({ method: "eth_requestAccounts" });
    if (next !== provider) {
      disconnect();
      provider = next;
      provider.on?.("accountsChanged", onAccountsChanged);
      provider.on?.("chainChanged", onChainChanged);
    }
    account = accounts[0] ?? null;
    await refreshChain();
    renderWallet();
  } catch (e) {
    setStatus($("wallet"), `Connect failed: ${e.message || e}`, "err");
  }
};

// ---- domain ---------------------------------------------------------------

const renderChainSelect = () => {
  $("chain").replaceChildren(
    ...CHAINS.map((c) => new Option(chainLabel(c.id), String(c.id))),
    new Option("custom chainId…", "custom"),
    new Option("— none (omit chainId) —", "none"),
  );
};

const setChainSelect = (chainId) => {
  const known = chainId !== null && chainById(chainId);
  $("chain").value = chainId === null ? "none" : known ? String(chainId) : "custom";
  $("chainCustom").value = chainId !== null && !known ? String(chainId) : "";
  $("chainCustom").classList.toggle("hidden", $("chain").value !== "custom");
};

$("chain").onchange = () => $("chainCustom").classList.toggle("hidden", $("chain").value !== "custom");

const selectedChainId = () => {
  if ($("chain").value === "none") return null;
  const id = Number($("chain").value === "custom" ? $("chainCustom").value : $("chain").value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("chainId must be a positive integer");
  return id;
};

// Empty fields are left out of the domain, and so out of EIP712Domain.
const readDomain = () => {
  const domain = {};
  const name = $("domainName").value.trim();
  const version = $("domainVersion").value.trim();
  const chainId = selectedChainId();
  const verifyingContract = $("domainContract").value.trim();
  const salt = $("domainSalt").value.trim();
  if (name) domain.name = name;
  if (version) domain.version = version;
  if (chainId !== null) domain.chainId = chainId;
  if (verifyingContract) domain.verifyingContract = verifyingContract;
  if (salt) domain.salt = salt;
  return domain;
};

// ---- types and message fields ---------------------------------------------

const readTypes = () => {
  let types;
  try { types = JSON.parse($("types").value || "{}"); } catch { throw new Error("types is not valid JSON"); }
  checkTypes(types);
  const { EIP712Domain, ...structs } = types;
  return structs;
};

const renderPrimaryTypes = (preferred) => {
  const select = $("primaryType");
  const current = preferred ?? select.value;
  let names = [];
  try {
    names = Object.keys(readTypes());
    setStatus($("typesStatus"), "");
  } catch (e) {
    setStatus($("typesStatus"), e.message, "err");
    return;
  }
  select.replaceChildren(...names.map((n) => new Option(n, n)));
  if (names.includes(current)) select.value = current;
};

const formatFieldValue = (type, value) => {
  if (value === undefined) return "";
  if (isAtomicType(type)) return String(value);
  return JSON.stringify(value, null, 2);
};

// Renders one input per field of the primary type: a line for atomic types, a JSON box for
// structs and arrays. Without values it keeps whatever the inputs held, matched by field name.
const renderFields = (values) => {
  const previous = Object.fromEntries([...$("fields").querySelectorAll("[data-name]")].map((el) => [el.dataset.name, el.value]));
  let fields = [];
  try { fields = readTypes()[$("primaryType").value] ?? []; } catch { return; }
  $("fields").replaceChildren(...fields.map((f) => {
    const wrapper = document.createElement("div");
    const label = document.createElement("label");
    const hint = document.createElement("span");
    hint.className = "muted";
    hint.textContent = ` ${f.type}`;
    label.append(f.name, hint);
    const input = document.createElement(isAtomicType(f.type) ? "input" : "textarea");
    input.dataset.name = f.name;
    input.dataset.type = f.type;
    input.value = values ? formatFieldValue(f.type, values[f.name]) : (previous[f.name] ?? "");
    wrapper.append(label, input);
    return wrapper;
  }));
};

$("types").addEventListener("input", () => { renderPrimaryTypes(); renderFields(); });
$("primaryType").onchange = () => renderFields();

const parseFieldValue = (name, type, raw) => {
  if (!isAtomicType(type)) {
    try { return JSON.parse(raw); } catch { throw new Error(`message.${name} (${type}) is not valid JSON`); }
  }
  if (type === "string") return raw;
  const value = raw.trim();
  if (type === "bool" && (value === "true" || value === "false")) return value === "true";
  return value;
};

const readMessage = () => Object.fromEntries(
  [...$("fields").querySelectorAll("[data-name]")].map((el) => [el.dataset.name, parseFieldValue(el.dataset.name, el.dataset.type, el.value)]),
);

// ---- typed data -----------------------------------------------------------

$("build").onclick = () => {
  try {
    const domain = readDomain();
    const types = readTypes();
    const typedData = { types: { EIP712Domain: domainType(domain), ...types }, primaryType: $("primaryType").value, domain, message: readMessage() };
    const filled = fillPlaceholders(typedData, { account: account ?? undefined, chainId: domain.chainId ?? walletChainId ?? undefined });
    $("typed").value = JSON.stringify(filled, null, 2);
    if (!account && findPlaceholder(filled) === "{{account}}") throw new Error("the message uses {{account}} — connect a wallet first");
    parseTypedData($("typed").value);
    setStatus($("typedStatus"), "Typed data built.", "ok");
  } catch (e) {
    setStatus($("typedStatus"), e.message, "err");
  }
  checkChainMismatch();
};

$("typed").addEventListener("input", () => {
  try {
    const { derivedDomainType } = parseTypedData($("typed").value);
    setStatus($("typedStatus"), derivedDomainType ? "Valid. types.EIP712Domain is missing; it is derived from the domain at signing." : "Valid.", "ok");
  } catch (e) {
    setStatus($("typedStatus"), e.message, "err");
  }
  checkChainMismatch();
});

// ---- sign -----------------------------------------------------------------

// Wallets refuse to sign a domain chainId that differs from the active chain.
const checkChainMismatch = () => {
  $("switch").classList.add("hidden");
  if (!account) return;
  let chainId;
  try { ({ chainId } = parseTypedData($("typed").value)); } catch { return; }
  if (chainId !== null && chainId !== walletChainId) {
    setStatus($("signStatus"), `The wallet is on ${chainLabel(walletChainId)} but the typed data is for ${chainLabel(chainId)}. Switch first.`, "warn");
    $("switch").classList.remove("hidden");
  } else {
    setStatus($("signStatus"), `Ready to sign${chainId === null ? "" : ` on ${chainLabel(chainId)}`}.`, "ok");
  }
};

$("switch").onclick = async () => {
  try {
    const { chainId } = parseTypedData($("typed").value);
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHexChainId(chainId) }] });
    } catch (e) {
      const chain = chainById(chainId);
      if (e.code !== 4902 || !chain) throw e;
      await provider.request({ method: "wallet_addEthereumChain", params: [addChainParams(chain)] });
    }
    await refreshChain();
    renderWallet();
  } catch (e) {
    setStatus($("signStatus"), `Switch failed: ${e.message || e}`, "err");
  }
};

// A template's signerField names the message field that must hold the signing address.
const checkSigner = (td) => {
  const field = activeTemplate?.signerField;
  if (!field || td.primaryType !== activeTemplate.typedData.primaryType) return;
  const value = getPath(td.message, field);
  if (typeof value !== "string" || value.toLowerCase() !== account.toLowerCase()) {
    throw new Error(`message.${field} (${value}) is not the connected account ${account}; the template expects the signer there`);
  }
};

$("sign").onclick = async () => {
  try {
    if (!account) throw new Error("connect a wallet first");
    const { td, chainId } = parseTypedData($("typed").value);
    await refreshChain();
    if (chainId !== null && chainId !== walletChainId) { checkChainMismatch(); return; }
    checkSigner(td);
    setStatus($("signStatus"), "Waiting for the wallet…");
    const signature = await provider.request({ method: "eth_signTypedData_v4", params: [account, JSON.stringify(td)] });
    showResult(td, chainId, signature);
    setStatus($("signStatus"), `Signed${chainId === null ? "" : ` on ${chainLabel(chainId)}`} by ${account}.`, "ok");
  } catch (e) {
    setStatus($("signStatus"), `Sign failed: ${e.message || e}`, "err");
  }
};

// ---- result ---------------------------------------------------------------

const clearResult = () => {
  ["signature", "rsv", "message", "output"].forEach((id) => { $(id).textContent = EMPTY; });
  $("outputBlock").classList.toggle("hidden", !activeTemplate?.output);
  $("outputLabel").textContent = activeTemplate?.outputLabel ?? "Template output";
};

const showResult = (td, chainId, signature) => {
  $("signature").textContent = signature;
  $("rsv").textContent = splitSignature(signature);
  $("message").textContent = JSON.stringify(td.message);
  if (!activeTemplate?.output) return;
  const vars = { signature, account, chainId: chainId ?? undefined, chainName: chainById(chainId)?.name, domain: td.domain, message: td.message, typedData: td };
  $("output").textContent = JSON.stringify(fillPlaceholders(activeTemplate.output, vars), null, 2);
};

document.querySelectorAll("[data-copy]").forEach((btn) => {
  btn.onclick = async () => {
    const text = $(btn.dataset.copy).textContent;
    if (!text || text === EMPTY) return;
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = old), 1200);
  };
});

// ---- init -----------------------------------------------------------------

renderChainSelect();
setChainSelect(CHAINS[0].id);
renderWalletSelect();
onWalletsChanged(renderWalletSelect);
renderTemplateSelect();
applyTemplate(templates.find((t) => t.id === $("template").value) ?? null);
if (presetError) setStatus($("templateDescription"), `Preset ignored: ${presetError}`, "err");
clearResult();
