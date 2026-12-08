# eip712-signer

One static page that builds EIP-712 typed data and signs it with the browser wallet
(`eth_signTypedData_v4`). Use it to produce real wallet signatures for backends and contracts that
verify EIP-712 signatures, without a dApp frontend.

Served by Vite, because wallet extensions do not inject into `file://` pages:

```
npm install
npm run dev
```

Opens `http://localhost:5181/` in the default browser; use the one that has the wallet.

## Flow

1. Pick the wallet (any EIP-6963 wallet; `window.ethereum` when none announces itself) and
   **Connect**.
2. Pick a template, or none. A template fills the domain, the types, the primary type and the
   message fields.
3. Edit the domain and the message fields, then press **Build typed data**. Or paste complete typed
   data JSON straight into the typed data box.
4. If the wallet is on another chain than `domain.chainId`, press **Switch** (wallets refuse a domain
   `chainId` that differs from the active chain). Chains the wallet does not know yet are added
   from [src/chains.js](src/chains.js).
5. **Sign**, then copy the signature, the signed message or the template output.

## Form

- **Domain**: empty fields are left out of the domain. `types.EIP712Domain` is always derived from
  the fields that are set, in the canonical order (`name`, `version`, `chainId`,
  `verifyingContract`, `salt`). Pasted typed data without `EIP712Domain` gets it derived the same way.
- **Message**: one input per field of the primary type. Atomic types take the plain value
  (`true`/`false` for `bool`, decimal or `0x` strings for integers); structs and arrays take JSON.
- **Placeholders** in message values: `{{account}}` (connected address) and `{{chainId}}` (domain
  `chainId`, else the wallet's chain). They are resolved when the typed data is built.
- **Validation** before signing: the message is checked recursively against the types (addresses,
  integers, `bytesN` length, fixed array length, nested structs), and no placeholder may be left.

## Templates

Templates are JSON files, loaded at startup:

- `templates/*.json` — shipped with the repo.
- `templates/local/*.json` — gitignored, for private or project-specific templates. Restart
  `npm run dev` after adding one.

```json
{
  "name": "Shown in the picker",
  "description": "Shown under the picker.",
  "typedData": {
    "types": { "Auth": [{ "name": "token", "type": "string" }, { "name": "address", "type": "address" }] },
    "primaryType": "Auth",
    "domain": { "name": "ExampleApp", "version": "1", "chainId": 1, "verifyingContract": "0x0000000000000000000000000000000000000000" },
    "message": { "token": "", "address": "{{account}}" }
  },
  "signerField": "address",
  "outputLabel": "Request body fragment",
  "output": { "address": "{{message.address}}", "message": "{{message}}", "signature": "{{signature}}" }
}
```

| Field | Meaning |
| --- | --- |
| `typedData` | Fills the form. A missing `domain.chainId` selects "omit chainId". |
| `signerField` | Optional. Dotted path of the message field that must hold the signing address; signing is refused otherwise. |
| `output` | Optional. JSON rendered after signing, with placeholders resolved: `{{signature}}`, `{{account}}`, `{{chainId}}`, `{{chainName}}`, `{{domain}}`, `{{message}}`, `{{typedData}}`, and dotted paths such as `{{message.address}}`. A string that is exactly one placeholder takes the raw value (object, number); otherwise the value is interpolated as text. |
| `outputLabel` | Optional. Label of the output block. |

## Preset (URL query / `.env`)

A preset is a template configured from the environment or the page URL instead of a JSON file. It
starts from a base template, overrides its domain, message fields and output, appears first in the
picker and is selected at startup.

Each key is read from the URL query first, then from its `VITE_PRESET_*` variable. Copy
[.env.example](.env.example) to `.env.local` (gitignored) for a fixed setup. Vite mode files override
it: `npm run dev -- --mode prod` also loads `.env.prod.local`. Restart `npm run dev` after changing a
`.env` file. An unset key keeps the base template's value; an empty value clears it.

| URL query | Variable | Meaning |
| --- | --- | --- |
| `template` | `VITE_PRESET_TEMPLATE` | Required. Base template, as its path under `templates/` (`address-ownership.json`, `local/my-app.json`). |
| `name` | `VITE_PRESET_NAME` | Name in the picker. |
| `description` | `VITE_PRESET_DESCRIPTION` | Text under the picker. |
| `domain.name`, `domain.version`, `domain.verifyingContract`, `domain.salt` | `VITE_PRESET_DOMAIN_NAME`, `..._VERSION`, `..._VERIFYING_CONTRACT`, `..._SALT` | Domain fields. |
| `domain.chainId` | `VITE_PRESET_DOMAIN_CHAIN_ID` | Decimal chain id; empty omits `chainId`. |
| `message` | `VITE_PRESET_MESSAGE` | JSON object of message field values, merged over the base template's message. |
| `message.<field>` | — | One message field: the plain value for atomic types, JSON for structs and arrays. |
| `signerField` | `VITE_PRESET_SIGNER_FIELD` | See the template fields. |
| `output` | `VITE_PRESET_OUTPUT` | JSON, see the template fields. |
| `outputLabel` | `VITE_PRESET_OUTPUT_LABEL` | See the template fields. |

Example, on top of the shipped ownership template:

```
http://localhost:5181/?template=address-ownership.json&domain.name=ExampleApp&domain.chainId=11155111&message.token=abc
```

A preset that cannot be built (unknown template, invalid JSON, bad `chainId`) is left out of the
picker and the reason is shown under it.
