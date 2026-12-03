# Labtoso Tools

Login-geschützter Skript-Vault für **Batch/VBS**, **C++ Remakes** und **Android/Kotlin** im Designsystem von `musik.labtoso.de` (`Fraunces`, `Schibsted Grotesk`, `JetBrains Mono`).

## Features

- **Login-Gate & Rollenmodell**: Zwei Accounts (`user` zum Lesen/Herunterladen, `admin` mit Vollzugriff). Ohne Anmeldung sind weder Skript-Liste noch Downloads verfügbar.
- **Verschlüsselter Vault (`data/vault.enc.json`)**: Skripte werden mit **AES-256-GCM** gespeichert; der Vault-Schlüssel ist in `data/auth.json` pro Account per **PBKDF2-SHA256** gewrappt (keine Klartext-Passwörter im Repo).
- **Manueller Admin-Upload**: Drag & Drop oder Code-Editor für Text- und Binärdateien, lokale Versions-Snapshots in IndexedDB inkl. Rollback sowie direkter GitHub-Push über einen lokal im Admin-Browser gespeicherten Fine-Grained Token (`Labtoso/Tools`, `Contents: Write`).
- **GitHub Pages Static Deployment**: Nutzt den konfigurierten Workflow [`.github/workflows/static.yml`](.github/workflows/static.yml) automatisch bei jedem Push auf `main`.
