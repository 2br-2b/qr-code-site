# qr-code-site

Static QR code generator served at https://qr.theboxofwires.com. Codes are generated in the browser as you type; no build step, no server code, no external requests.

- `public-html/` is the web root (served by the `static-sites` app in MyFluxCluster via git-sync).
- `public-html/vendor/qrcode-2.0.4.js` is [kazuhikoarase/qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT), copied unmodified from the npm tarball (`sha512-mZSiP6RnbHl4xL2Ap5HfkjLnmxfKcPWpWe/c+5XxCuetEenqmNFf1FH/ftXPCtFG5/TDobjsjz6sSNL0Sr8Z9g==`).
- New code types: subclass `BaseQrType` in `public-html/app.js` and add an instance to the list passed to `QrApp`.

Run locally: `python3 -m http.server -d public-html`.
