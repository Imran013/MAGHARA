# Third-party notices

## Common password list (SEC-23)

- File: `src/server/shared/common-passwords.json` (100,000 entries, one JSON string per line)
- Source: SecLists, `Passwords/Common-Credentials/Pwdb_top-100000.txt`
  https://github.com/danielmiessler/SecLists/blob/master/Passwords/Common-Credentials/Pwdb_top-100000.txt
- Licence: MIT, Copyright (c) 2018 Daniel Miessler
- SHA-256 of the source file: `07f876a616f08fb2cc5c3e0ce04e4a6d1123380580472b0997baebc4e8226977`
- SHA-256 of the committed JSON: `e6d67d596b9842f50bca72eca6e5d18419a1c56387e33eb7a5ac6ecf302a2084`
- Use: loaded once server-side and compared after NFKC + lower-casing. No runtime network lookup.
