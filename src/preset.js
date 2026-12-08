// Preset: a template configured from the environment and the page URL instead of a JSON file.
// It starts from a base template and overrides its domain, message fields and output.
// Every key is read from the URL query first, then from its VITE_PRESET_* variable (.env files,
// see .env.example). No key set means no preset.

import { isAtomicType } from "./eip712.js";

export const PRESET_ID = "preset";

const SOURCES = {
  name: "VITE_PRESET_NAME",
  description: "VITE_PRESET_DESCRIPTION",
  template: "VITE_PRESET_TEMPLATE",
  "domain.name": "VITE_PRESET_DOMAIN_NAME",
  "domain.version": "VITE_PRESET_DOMAIN_VERSION",
  "domain.chainId": "VITE_PRESET_DOMAIN_CHAIN_ID",
  "domain.verifyingContract": "VITE_PRESET_DOMAIN_VERIFYING_CONTRACT",
  "domain.salt": "VITE_PRESET_DOMAIN_SALT",
  message: "VITE_PRESET_MESSAGE",
  signerField: "VITE_PRESET_SIGNER_FIELD",
  output: "VITE_PRESET_OUTPUT",
  outputLabel: "VITE_PRESET_OUTPUT_LABEL",
};

const DOMAIN_FIELDS = ["name", "version", "chainId", "verifyingContract", "salt"];
const MESSAGE_PARAM_PREFIX = "message.";

// URL query value, else the environment variable; undefined when neither is set.
const readSource = (params, key) => {
  if (params.has(key)) return params.get(key);
  return import.meta.env[SOURCES[key]];
};

const parseJson = (key, raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`preset ${key} is not valid JSON`);
  }
};

// Unset keeps the base template's value; an empty value clears it.
const readOverride = (params, key, baseValue) => {
  const raw = readSource(params, key);
  if (raw === undefined) return baseValue;
  return raw === "" ? undefined : raw;
};

const readJsonOverride = (params, key, baseValue) => {
  const raw = readSource(params, key);
  if (raw === undefined) return baseValue;
  return raw === "" ? undefined : parseJson(key, raw);
};

// Returns { preset } (null when no key is set) or { error } when the configuration is unusable.
export const loadPreset = (templates) => {
  const params = new URLSearchParams(location.search);
  const sourceKeys = Object.keys(SOURCES);
  const messageParams = [...params.entries()].filter(([key]) => key.startsWith(MESSAGE_PARAM_PREFIX));
  const configuredInUrl = sourceKeys.some((key) => params.has(key)) || messageParams.length > 0;
  const configuredInEnv = sourceKeys.some((key) => import.meta.env[SOURCES[key]] !== undefined);
  if (!configuredInUrl && !configuredInEnv) return { preset: null };

  try {
    const baseId = readSource(params, "template");
    if (!baseId) throw new Error("preset template is not set");
    const base = templates.find((t) => t.id === baseId);
    if (!base) throw new Error(`preset template '${baseId}' is not in templates/`);
    const { types = {}, primaryType, domain = {}, message = {} } = base.typedData;

    const presetDomain = { ...domain };
    for (const field of DOMAIN_FIELDS) {
      const value = readOverride(params, `domain.${field}`, domain[field]);
      if (value === undefined) delete presetDomain[field];
      else presetDomain[field] = value;
    }
    if (presetDomain.chainId !== undefined) {
      const chainId = Number(presetDomain.chainId);
      if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error(`preset domain.chainId '${presetDomain.chainId}' is not a positive integer`);
      presetDomain.chainId = chainId;
    }

    // ?message.<field> sets one field: the plain value for atomic types, JSON for structs and arrays.
    const messageOverrides = readJsonOverride(params, "message", {}) ?? {};
    const messageIsObject = typeof messageOverrides === "object" && !Array.isArray(messageOverrides);
    if (!messageIsObject) throw new Error("preset message must be a JSON object of field values");
    const fields = types[primaryType] ?? [];
    for (const [key, value] of messageParams) {
      const name = key.slice(MESSAGE_PARAM_PREFIX.length);
      const type = fields.find((f) => f.name === name)?.type;
      const atomic = !type || isAtomicType(type);
      messageOverrides[name] = atomic ? value : parseJson(key, value);
    }

    const preset = {
      ...base,
      id: PRESET_ID,
      name: readSource(params, "name") || `${base.name} (preset)`,
      description: readOverride(params, "description", base.description),
      typedData: { types, primaryType, domain: presetDomain, message: { ...message, ...messageOverrides } },
      signerField: readOverride(params, "signerField", base.signerField),
      output: readJsonOverride(params, "output", base.output),
      outputLabel: readOverride(params, "outputLabel", base.outputLabel),
    };
    return { preset };
  } catch (e) {
    return { error: e.message };
  }
};
