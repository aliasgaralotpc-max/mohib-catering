# Mohib Cattering – Ordering Website
Run locally: `ADMIN_PASSWORD="your-strong-password" node server.js` (Node 22.13+), then open http://localhost:3000 and http://localhost:3000/admin
Data lives in `./data` (SQLite DB + uploaded photos). Back this folder up. Set DATA_DIR to move it (e.g. a persistent disk on your host).

## Deploy (Render.com example)
1. Put this folder on GitHub. 2. Render → New Web Service → connect repo. Build: (empty) · Start: `node server.js`
3. Environment: `ADMIN_PASSWORD` = strong password, `DATA_DIR` = `/var/data`. 4. Add a Disk mounted at `/var/data` (keeps menu + photos).
Change WhatsApp/phone/name/delivery fee anytime in Admin → Settings (no code edits). QR code: generate one for your site URL at any free QR tool.
