# Recipe Admin

A local-only editor for the public app's recipe catalog. It writes directly to
`../web/data/meals.json` and stores uploaded images in `../web/public/assets/`.

## Run it

```bash
cd admin
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5174`. The server deliberately binds to the loopback address and the
filesystem API exists only in the Vite development server. This project is not part of the
public site's build or deployment.

The editor converts uploaded JPEG, PNG, and WebP images to a reasonably sized WebP in the
browser before saving them. Replaced and deleted images are retained because another recipe
may still reference the same file; unused assets can be removed manually.

## Verify it

```bash
pnpm check
```
