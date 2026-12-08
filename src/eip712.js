// EIP-712 typed data helpers: EIP712Domain derivation, placeholder substitution, validation.
// Pure functions, no DOM.

// Canonical EIP712Domain field order (EIP-712, "Definition of domainSeparator").
const DOMAIN_FIELDS = [
  { name: "name", type: "string" },
  { name: "version", type: "string" },
  { name: "chainId", type: "uint256" },
  { name: "verifyingContract", type: "address" },
  { name: "salt", type: "bytes32" },
];

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HEX_BYTES = /^0x([0-9a-fA-F]{2})*$/;
const INTEGER = /^-?\d+$|^0x[0-9a-fA-F]+$/;
const ATOMIC = /^(string|address|bool|bytes\d*|u?int\d*)$/;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/;
const PLACEHOLDERS = new RegExp(PLACEHOLDER.source, "g");
const WHOLE_PLACEHOLDER = new RegExp(`^${PLACEHOLDER.source}$`);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const isAtomicType = (type) => ATOMIC.test(type);

// The EIP712Domain fields the domain actually sets, in canonical order.
export const domainType = (domain) => DOMAIN_FIELDS.filter((f) => domain[f.name] !== undefined);

// Reads a dotted path ("from.wallet") out of an object.
export const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

// Resolves {{key}} / {{a.b}} placeholders in every string of value. A string that is exactly one
// placeholder takes the variable's raw value (object, number, ...); otherwise the value is
// interpolated as text. Unknown keys stay in place so validation can report them.
export const fillPlaceholders = (value, vars) => {
  if (typeof value === "string") {
    const whole = value.match(WHOLE_PLACEHOLDER);
    if (whole) return getPath(vars, whole[1]) ?? value;
    return value.replace(PLACEHOLDERS, (match, key) => {
      const v = getPath(vars, key);
      if (v === undefined) return match;
      return typeof v === "string" ? v : JSON.stringify(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => fillPlaceholders(v, vars));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillPlaceholders(v, vars)]));
  return value;
};

export const findPlaceholder = (value) => JSON.stringify(value).match(PLACEHOLDER)?.[0] ?? null;

export const checkTypes = (types) => {
  if (!isObject(types)) throw new Error("types must be a JSON object");
  for (const [name, fields] of Object.entries(types)) {
    if (!Array.isArray(fields) || fields.some((f) => typeof f?.name !== "string" || typeof f?.type !== "string")) {
      throw new Error(`types.${name} must be an array of { name, type }`);
    }
  }
};

// Checks value against an EIP-712 type; throws with the path of the first mismatch.
const checkValue = (types, type, value, path) => {
  if (value === undefined || value === null) throw new Error(`${path} is missing`);
  const array = type.match(/^(.+)\[(\d*)\]$/);
  if (array) {
    if (!Array.isArray(value)) throw new Error(`${path} must be an array (${type})`);
    if (array[2] && value.length !== Number(array[2])) throw new Error(`${path} must have ${array[2]} items (${type})`);
    value.forEach((v, i) => checkValue(types, array[1], v, `${path}[${i}]`));
    return;
  }
  if (types[type]) {
    if (!isObject(value)) throw new Error(`${path} must be an object (${type})`);
    types[type].forEach((f) => checkValue(types, f.type, value[f.name], `${path}.${f.name}`));
    return;
  }
  if (type === "string") {
    if (typeof value !== "string") throw new Error(`${path} must be a string`);
  } else if (type === "address") {
    if (typeof value !== "string" || !ADDRESS.test(value)) throw new Error(`${path} is not a 0x-prefixed 20-byte hex address`);
  } else if (type === "bool") {
    if (typeof value !== "boolean") throw new Error(`${path} must be true or false`);
  } else if (/^bytes\d*$/.test(type)) {
    const size = type.slice(5);
    if (typeof value !== "string" || !HEX_BYTES.test(value)) throw new Error(`${path} must be 0x-prefixed hex (${type})`);
    if (size && (value.length - 2) / 2 !== Number(size)) throw new Error(`${path} must be ${size} bytes (${type})`);
  } else if (/^u?int\d*$/.test(type)) {
    const ok = (typeof value === "number" && Number.isSafeInteger(value)) || (typeof value === "string" && INTEGER.test(value));
    if (!ok) throw new Error(`${path} must be an integer, as a number or a decimal / 0x string (${type})`);
  } else {
    throw new Error(`${path} has type '${type}', which is neither atomic nor defined in types`);
  }
};

// Parses and validates eth_signTypedData_v4 typed data. Adds types.EIP712Domain derived from the
// domain when it is missing (wallets require it). chainId is null when the domain has none.
export const parseTypedData = (raw) => {
  if (!raw.trim()) throw new Error("typed data is empty — build it or paste it");
  let td;
  try { td = JSON.parse(raw); } catch { throw new Error("typed data is not valid JSON"); }
  if (!isObject(td)) throw new Error("typed data must be a JSON object");
  checkTypes(td.types);
  if (!isObject(td.domain)) throw new Error("typed data needs a 'domain' object");
  if (!isObject(td.message)) throw new Error("typed data needs a 'message' object");
  if (typeof td.primaryType !== "string" || !td.types[td.primaryType]) throw new Error(`primaryType '${td.primaryType}' is not defined in types`);
  const placeholder = findPlaceholder(td);
  if (placeholder) throw new Error(`unresolved placeholder ${placeholder}`);

  const derivedDomainType = !td.types.EIP712Domain;
  if (derivedDomainType) td = { ...td, types: { EIP712Domain: domainType(td.domain), ...td.types } };
  checkValue(td.types, "EIP712Domain", td.domain, "domain");
  checkValue(td.types, td.primaryType, td.message, "message");

  const chainId = td.domain.chainId === undefined ? null : Number(td.domain.chainId);
  if (chainId !== null && !(Number.isSafeInteger(chainId) && chainId > 0)) throw new Error("domain.chainId must be a positive integer");
  return { td, chainId, derivedDomainType };
};

export const splitSignature = (signature) => {
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) return "(not a 65-byte signature)";
  return `r: 0x${signature.slice(2, 66)}\ns: 0x${signature.slice(66, 130)}\nv: ${parseInt(signature.slice(130), 16)}`;
};
