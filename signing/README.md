# signing

The project's signing material, committed here by the owner's decision: anyone with read access
to this private repository can sign builds as stargazing.tv, so access to it is the key's only
protection. Never copy these files elsewhere, print them, or paste a password into a log.

| File                          | What                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `stargazing-release.keystore` | The Android release key (PKCS #12 keystore, alias `stargazing`)              |
| `windows.p12`                 | The self-signed Windows code signing certificate and its key                 |
| `macos.p12`                   | The self-signed macOS code signing certificate (common name `stargazing.tv`) |
| `passwords.json`              | Their passwords (format `stargazing-signing`, version 0)                     |

The release reads them from the checkout (`packages/releases/src/signing.ts`,
`scripts/release/signing.ts`, `scripts/release/macos-keychain.ts`, `desktop/scripts/package.ts`),
and masks every password in its logs. Replacing the Android key breaks updates for every
installed app, and replacing the macOS certificate breaks macOS updates: see
`docs/architecture/releases.md`, Keys and certificates.
