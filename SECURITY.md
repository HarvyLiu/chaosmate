# Security policy

## Report a vulnerability privately

Use [Report a vulnerability on GitHub](https://github.com/HarvyLiu/chaosmate/security/advisories/new) for a suspected vulnerability in the Chaosmate site, Online Worker, or release process. Include the affected area or version, what you observed, and the possible impact. Redact live room codes, resume tokens, credentials, and personal data. Keep vulnerability details out of public issues and pull requests while the report is being investigated.

## What matters for Chaosmate

- **Online rooms** — room actions are authorized for the correct seat. Opponents receive only their permitted view. Private hands, future draws, sealed combat picks, and resume tokens stay private.
- **Deck sharing** — treat pasted codes as untrusted text. Validate the full deck under the destination rules and require explicit confirmation before changing a saved draft.
- **Contributions and releases** — review dependencies, build scripts, new network access, and deployment configuration. Contributor jobs and preview builds must have the minimum necessary access. Production secrets stay in trusted release environments.

Use your own local game or a room you control when checking a suspected issue. Ordinary gameplay bugs and balance suggestions belong in [GitHub Issues](https://github.com/HarvyLiu/chaosmate/issues).
