# Dependency & Supply Chain Security — Koharu Atelier (`nobuhiko-fashion`)

**Assessment Date:** 2026-12-10  
**Package Managers & Lockfiles:** `package.json`, `package-lock.json`, `bun.lock`

---

## 1. Baseline Vulnerability Findings & Remediation

During initial reconnaissance (`npm audit`), **4 high-severity transitive vulnerabilities** were identified in `@grpc/grpc-js <=1.13.5` (pulled in by `@firebase/firestore` -> `firebase@13.4.0`):
- **GHSA-m9gg-hp2v-232j (CWE-295, CVSS 7.4 High):** Improper certificate validation in `getAuthContext` under certain configurations.
- **GHSA-f596-whhp-79r4 (CWE-550, CVSS 3.7 Low / flagged via tree):** Server error message exposure in status messages.

Additionally, `esbuild@^0.25.0` conflicted with `vite@8.4.2` (`peerOptional esbuild@"^0.27.0 || ^0.28.0"`), blocking clean `npm install` without `--legacy-peer-deps`.

### Actions Implemented
1. Added `"overrides": { "@grpc/grpc-js": "^1.14.7" }` in `package.json`.
2. Aligned `esbuild` devDependency to `^0.28.2`.
3. Re-ran clean `npm install` (without `--legacy-peer-deps`) and generated `package-lock.json`.
4. Verified post-remediation `npm audit --audit-level=high`: **0 vulnerabilities** (`found 0 vulnerabilities` across 401 audited packages).

---

## 2. Supply Chain Controls & CI/CD Gates

1. **Automated SCA Gate:** `.github/workflows/security.yml` executes `npm ci` + `npm audit --audit-level=high` on every push and pull request.
2. **SBOM Generation:** Pipeline generates a CycloneDX SBOM via `npm sbom --sbom-format=cyclonedx` for artifact traceability.
3. **Install Scripts Awareness:** `npm install` flagged 4 packages with lifecycle scripts (`@firebase/util`, `@google/genai`, `protobufjs`, `esbuild`). In hardened CI/production runners, review install scripts periodically and use `--ignore-scripts` where native binaries are pre-cached or verified.
4. **Zero-Dependency Security Primitives:** Server JWT (`RS256` via Node `crypto` + Google JWKS), HMAC-SHA256, TOTP (RFC 6238), HKDF-SHA256, AES-256-GCM, and schema validation were implemented using Node.js 24 built-in `node:crypto` rather than adding unvetted third-party JWT/crypto packages.
5. **Remaining Supply Chain Recommendations:**
   - Enable Dependabot / Renovate for weekly lockfile PRs.
   - Commit `package-lock.json` alongside or in place of `bun.lock` if Node/npm is the primary CI runtime.
