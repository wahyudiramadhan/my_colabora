# Licensing notes (review before distributing — PRD §10)

- Collabora Online **source** is MPL-2.0. Modified MPL files must stay MPL and their source must be offered with any binary you distribute.
- The `collabora/code` Docker image is the **CODE development edition**. It is meant for home and testing use, shows nag dialogs, and is not supported for production. For 100 employees, either buy a Collabora subscription or build from source yourself.
- The stock image's `browser/dist/branding.css` is marked "(C) Collabora Productivity, All Rights Reserved". We replace it with our own file and do not ship theirs.
- Do not use Collabora, LibreOffice or Microsoft trademarks or logos in Pandora Office branding.
- The stock `browser/dist/branding.js` carries the same "All Rights Reserved" notice. `custom/theme/branding.js` is written from scratch: copy nothing from the stock file.
- Keep Help > About visible: it shows Collabora Online's version, git hash and copyright notice. Hiding links to Collabora websites (help, forum, feedback) is fine.
