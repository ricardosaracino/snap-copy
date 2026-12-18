# Snap Copy Web

**[Open Snap Copy](https://snapcopy.cc/)** · [Setup](#getting-started) ·
[Checks](#commands-and-checks) · [File transfers](#application-behavior) ·
[API configuration](#api-configuration) · [Deployment](#build-and-deployment) ·
[Privacy Policy](#privacy-policy) · [License](#license)

Snap Copy lets you share files between devices with a download link or QR code. Choose your files
or drop them onto the page. Once a file uploads successfully, open **Share** and scan the code
or open the link on another device. You don't need an account. Anyone with the sharing link can
access the files while they're available.

`snap-copy-web` is the Angular 22 frontend for Snap Copy. It uses TypeScript 6, RxJS, Tailwind CSS 4,
SCSS, and Optimus UI.
The separate [Snap Copy API](https://github.com/ricardosaracino/snap-copy-api) handles storage,
previews, support email, and cleanup. Its default cleanup window is about an hour.

The footer links to the [Android APK](https://github.com/ricardosaracino/snapcopy-android/tree/main/releases/latest/download)
and the [Windows x64 installer](https://github.com/ricardosaracino/snapcopy-explorer/tree/main/releases/latest/download).
The Windows release folder also contains installation instructions and a ZIP with the required runtimes.

## Getting started

Check your local tool versions with `node --version` and `npm --version`.

- Use a Node.js version that matches `^22.22.3 || ^24.15.0 || >=26.0.0`.
- Use npm 11.16.0, as specified by `packageManager` in [package.json](package.json).
- To upload, download, or send support messages locally, run the API at `http://localhost:3000`.
  Builds and automated tests can run without a live API.

Install the locked dependencies and start the frontend from the repository root.

```bash
npm ci
npm start
```

Open `http://localhost:4200/`. The development server reloads when you change source files and
proxies `/api/**` to the local API. You don't need a local environment file for the default API
address. To use a different one, copy [.env.example](.env.example) to `.env` and follow
[API configuration](#api-configuration).

Check that your terminal and IDE use a supported Node version. In Windows PowerShell, use
`npm.cmd` or `npx.cmd` if the execution policy blocks their PowerShell launchers.

### Dependency install scripts

The repository's `allowScripts` policy approves `@parcel/watcher`, `esbuild`, `lmdb`, and
`msgpackr-extract` by package name, including future versions. npm 11.16.0 warns about unreviewed
install scripts but still runs them by default. To see which packages need review without
changing the policy, run:

```bash
npm approve-scripts --allow-scripts-pending
```

After you've reviewed a new package's scripts, approve it by name with
`npm approve-scripts --no-allow-scripts-pin package-name`, then commit the updated `package.json`.
See the [npm approval documentation](https://docs.npmjs.com/cli/v11/commands/npm-approve-scripts/).

## Commands and checks

These commands use the tools installed in the project.

| Task                                             | Command                     |
|--------------------------------------------------|-----------------------------|
| Development server                               | `npm start`                 |
| Production build, including postbuild processing | `npm run build`             |
| Watch a development build                        | `npm run watch`             |
| Unit tests once                                  | `npm test -- --watch=false` |
| Unit tests in watch mode                         | `npm test`                  |
| Environment launcher and CSP validation tests    | `npm run test:config`       |
| All lint checks                                  | `npm run lint`              |
| TypeScript and template lint                     | `npm run lint:app`          |
| CSS and SCSS lint                                | `npm run lint:styles`       |
| Apply supported lint fixes                       | `npm run lint:fix`          |
| Format the project                               | `npm run format`            |
| Check project formatting                         | `npm run format:check`      |

Before submitting an application change, run the following checks from the repository root.

```bash
npm test -- --watch=false
npm run test:config
npm run lint
npm run format:check
npm run build
```

`npm start`, `npm run build`, and `npm run watch` embed their startup time in the application.
About displays it beneath the version in UTC as `Built yyyyMMddHHmm`, for example,
`Built 202612091430`. The timestamp stays fixed when you reopen About or reload the page.
Development serve/watch rebuilds retain the same timestamp until the process is restarted.
Direct Angular CLI commands and unit tests omit the timestamp by default.

App tests run through the Angular CLI unit-test builder with Vitest and jsdom. The `.spec.ts`
files sit alongside the components and state helpers they test. `test:config` uses Node's test
runner to check environment loading and the CSP postbuild script. End-to-end testing isn't set up.

To format just the file you're working on, use
`npx --no-install prettier --write path/to/changed-file`. ESLint checks TypeScript, templates,
accessibility, and Tailwind classes. Stylelint checks CSS and SCSS. Prettier uses
[.editorconfig](.editorconfig), [.prettierrc](.prettierrc), and [.prettierignore](.prettierignore).
You'll find the repository conventions and required checks in [AGENTS.md](AGENTS.md).

To generate a component with the local CLI, run
`npm run ng -- generate component component-name`.

## Application behavior

### Upload and share

- Choose or drop files up to 100,000,000 bytes each. Uploads start automatically and run one
  file at a time. New selections appear at the top of the list and join the end of the queue.
  Within a selection, files keep the order supplied by the picker or drop.
- The app keeps the first valid file for each exact filename, including failed files. A failed
  upload gets one automatic retry. **Retry** queues the remaining failures in their original
  order after pending uploads. To replace a file with another of the same name, remove it first.
- **Share** becomes available once at least one file uploads successfully. It shows an SVG QR code
  and a download link for the current group.
- Removing a completed upload asks the API to delete it. An already missing file counts as removed.
  Other errors restore the row and its preview so you can try again. You can't remove files while
  an upload or deletion is in progress.
- Each new instance of the upload page creates a new group identifier. Reloading starts a new
  session, so previous uploads won't appear in the UI. Closing the page doesn't delete files from
  the server. Links you've already shared keep working until the files expire or are removed.

[uploadSignal](src/app/upload/upload-signal.ts) manages the queue. The
[upload page](src/app/upload/upload.ts) keeps row order stable across retries and releases
temporary image URLs when previews change, files are removed, or you leave the page.

### Download

The download page loads the group's file list once. It shows filenames, sizes, and available
thumbnails in the order the API returns them. Reload the page to see later uploads. An empty
list can mean the files expired or were removed. If the list fails to load, the page prompts
you to reload.

- Each file starts checked. Use the circular checkbox beside its download button to exclude it.
  Unchecked files show **Ignored** and are skipped by individual downloads, batches, and retries.
  Check the file again to include it. Selection is disabled while transfers are in progress.
- You can download checked files individually or as a batch. When a batch starts, it takes a snapshot
  of the checked files from top to bottom, then downloads one file at a time with a 250 ms pause
  between files.
- Each file gets one automatic retry. If both attempts fail, its row moves to the top and the
  batch carries on with the remaining files. **Retry failed files** starts a batch with only the
  checked files that failed.
- The status above the list counts completed downloads among the checked files, including
  earlier downloads on this page. The completion notification counts the batch that just ended.
  Ignored files are excluded from progress and download counts.
  Download controls are disabled while transfers are in progress, or when no files are checked.
- The first batch starts immediately. For later batches, **Download** asks you to confirm the
  number of checked files. A file counts as downloaded when the browser receives the save request.
  If only one file appears, check the browser's permission for multiple downloads.
- During bulk downloads, the app tries to keep the device awake using Wake Lock when available,
  or a video fallback otherwise. This isn't guaranteed to work, but downloads continue if the
  request is refused. The app releases sleep prevention when the batch ends or the page is destroyed.

[downloadSignal](src/app/download/download-signal.ts) manages transfers and saves Blob responses,
using the attachment name from `Content-Disposition` when available and the listed filename
otherwise. If a thumbnail fails to load, the page shows a file icon instead.

### Transfer progress

Uploads and downloads use the same [blended progress calculation](src/app/transfer-progress.ts).
The bar gives **50% of its weight to file size and 50% to file count** for the current run.
Both parts advance as bytes transfer. A file that's halfway through contributes half its size
and half a file. Empty files count as one byte for the size calculation.

For example, suppose a 90 MB file goes first, followed by ten 1 MB files. Halfway through the
large file, the bar shows 25%. When it finishes, 90% of the bytes and 1 of 11 files have
transferred, so the bar shows 50%.

| Files transferred | Size progress | File count progress | Blended progress |
|-------------------|--------------:|--------------------:|-----------------:|
| Half of file 1    |           45% |                4.5% |              25% |
| 1 of 11           |           90% |                9.1% |              50% |
| 3 of 11           |           92% |               27.3% |              60% |
| 6 of 11           |           95% |               54.5% |              75% |
| 11 of 11          |          100% |                100% |             100% |

The app averages the two percentages before rounding to the nearest whole percent. Progress
stays at or below 99% until every transfer succeeds. Retrying a file resets only its contribution.
Adding files during a run can lower the percentage because the totals grow. Ignored downloads
are excluded from both totals.

The app recalculates queue totals when files enter or leave the queue or change status.
Between those changes, progress events update only the active transfers.

### Support

The Support dialog checks your email address and subject and requires a message that isn't blank.
While it's sending, you can't edit or close the dialog, which prevents duplicate submissions.
If sending fails, your entries stay in the form so you can try again. If it succeeds, the dialog
closes and a toast confirms it. Closing the dialog resets the form.

[emailSignal](src/app/email/email-signal.ts) tracks sending state and doesn't retry automatically.
You can also open the About and Privacy Policy dialogs from the header.
The same privacy policy is available as a standalone page at
[`/privacy-policy`](https://snapcopy.cc/privacy-policy). Edit [PRIVACY.md](PRIVACY.md) to update both
views. Angular bundles the file at build time so the prerendered page includes the full policy and
the dialog opens without an extra request.

Use a single `#` title, a `Last updated: YYYY-MM-DD` line, `##` section headings, blank lines between
paragraphs and `<support@snapcopy.cc>` for the email link. Keep the `<!-- #id -->` comments when
renaming sections so existing links still work. New sections get an ID from their heading.

## API configuration

Set `API_BASE_URL` in a `.env` file at the repository root or in your shell before you start or build
the app:

```dotenv
API_BASE_URL=/api
```

Values set in your shell override `.env`. If neither provides a value, the app uses `/api`. Setting
the value to an empty string uses the current origin's root endpoints. The client removes trailing
slashes when it builds request URLs.

`npm start`, `npm run build`, and `npm run watch` load this value through
[scripts/ng-with-env.mjs](scripts/ng-with-env.mjs) and Angular's build-time `define` option.
The value ends up in public browser JavaScript, so use it only for the API address. Rebuild or
restart after changing it. Direct Angular CLI commands and unit tests use the `/api` default in
[angular.json](angular.json) and don't load `.env` automatically. Tests or app providers can
override the injectable [API_BASE_URL](src/app/api/api-base-url.ts) token.

For example, if your same-origin reverse proxy uses `/files-api`, build from PowerShell like this:

```powershell
$env:API_BASE_URL = '/files-api'
npm run build
```

[proxy.conf.json](proxy.conf.json) forwards `/api/**` to `http://localhost:3000` during development
and strips the `/api` prefix. Restart the development server after changing the proxy.
You'll need a separate proxy in production because Angular's development proxy isn't included in
the build.

The API doesn't enable CORS, so use a same-origin API or reverse proxy. The client supports absolute
base URLs, but browser requests still need to meet CORS rules and the deployed CSP. The deployment
example below allows same-origin API connections.

### API client

[Api](src/app/api/api.ts) follows the API specification in the separate project's
`snap-copy-api/openapi.yaml`. You'll find the request and response types in
[api.models.ts](src/app/api/api.models.ts).

| Method                                  | Result                                                                                                |
|-----------------------------------------|-------------------------------------------------------------------------------------------------------|
| `uploadFileEvents(uuid, file)`          | `Observable<HttpEvent<UploadFileResponse>>` with upload progress and the final response               |
| `listFiles(uuid)`                       | `Observable<ListFilesResponse>` with file metadata, or an empty `files` array                         |
| `thumbnailUrl(path)`                    | A browser URL built from the API base and an already encoded thumbnail path                           |
| `downloadFileEvents(uuid, encFilename)` | `Observable<HttpEvent<Blob>>` with download progress and the final response                           |
| `deleteFile(uuid, encFilename)`         | `Observable<void>` emitting `undefined` after successful deletion                                     |
| `sendSupportEmail(request)`             | `Observable<SendSupportEmailResponse>` containing `{ sent: true }` after Mailtrap accepts the message |

Requests start when you subscribe to their Observables. Use the same original, nonempty group
identifier for file operations. The API accepts arbitrary strings, and the client URL-encodes each
path segment. Pass returned `encFilename` tokens back as they are, without decoding or
Base64URL-encoding them again. The separate `filename` field holds the original display name.

Each file in a listing has `encFilename`, `filename`, `size` in bytes, and a `thumbnailUrl` that can
be null. The page adds the configured API base URL to the start of thumbnail paths. Thumbnail URLs
stay the same when a file is replaced. The server sends `Cache-Control: no-store` so the preview
can still update.

Uploads send a browser `File`, including zero-byte files, under the multipart field `file`.
Let the browser set the multipart boundary. Upload progress needs `HttpClient` configured with
`withXhr()`, which the app config already provides. Uploading the same filename to the same group
replaces that file in the API, though the UI filters out duplicate selections.

Downloads keep the `Content-Disposition` and `Content-Length` headers. The calling code handles
saving the Blob. To delete a file, the client sends a DELETE request with no body. A successful
deletion returns HTTP 204. Missing files and repeated deletions return HTTP 404. You don't need to
authenticate with the API.

Errors come through as Angular `HttpErrorResponse` values. JSON error bodies contain `statusCode`,
`message`, and an optional `error`. Download error bodies can be Blobs because those requests use
`responseType: 'blob'`. Read and parse the Blob to display the server's error message.

### Support email API

`sendSupportEmail` posts `{ from, subject, body }` to `/mail` under the same API base URL.
Send one email address, a subject, and a message as raw text. The subject and message must not be
blank. The server trims `from` and `subject`, keeps the message's whitespace, and escapes the
submitted text when composing the email.

The backend sets the sender, recipient, and email-header subject. It uses the submitted `from`
address as Reply-To and includes the submitted subject in the message body. A successful response
means Mailtrap's API accepted the message; it doesn't confirm delivery to the inbox. Invalid input
returns HTTP 400, and provider failures return HTTP 502. Keep mail provider credentials in the
backend configuration.

## Structure and styling

The app starts in [src/main.ts](src/main.ts) in the browser and uses
[src/main.server.ts](src/main.server.ts) as the server entrypoint during builds. Standalone features
live under `src/app/`, with shared providers in [app.config.ts](src/app/app.config.ts) and lazy
feature routes in [app.routes.ts](src/app/app.routes.ts). The About, Privacy Policy, and Support
dialogs are part of the application shell. Opening them keeps the current route and transfers
intact. The upload page includes its Share dialog and the download page includes its confirmation
dialog. Opening a dialog requires no additional JavaScript download.

Tailwind CSS 4 and the Optimus Tailwind extension are loaded through
[src/tailwind.css](src/tailwind.css) and processed by the PostCSS plugin in
[.postcssrc.json](.postcssrc.json). Angular loads this stylesheet before
[src/styles.scss](src/styles.scss). Use utilities for layout and appearance, and SCSS for styles
that utilities don't cover.

[theme.ts](src/app/theme.ts) builds on Aura with a fuchsia primary palette. The `app-dark` class on
the root HTML element controls both Optimus dark mode and Tailwind's dark variant. Global styles
provide a dark background and text colors before the theme loads. Keep the CSS layer order
`theme, base, optimus, components, utilities` the same in the Tailwind entry and the Optimus
provider. Unlayered SCSS takes precedence over layered styles.

See [AGENTS.md](AGENTS.md) for component, accessibility, state, testing, and formatting conventions.

## Rendering, SEO, and assets

The build produces static files with client hydration.
[Server routes](src/app/app.routes.server.ts) prerender `/` into `index.html` and `/privacy-policy`
into `privacy-policy/index.html`. Requests for `/download/:uuid` and other fallback routes use the
`index.csr.html` client shell. The frontend needs a static file server, and the API runs separately.

Search engines can index the homepage and privacy policy, which use `https://snapcopy.cc/` and
`https://snapcopy.cc/privacy-policy` as their canonical URLs.
Download pages and the client shell use `noindex, nofollow`.
[PageSeoStrategy](src/app/page-seo.ts) updates titles, descriptions, robots metadata, and
canonical/Open Graph URLs from route data.
[public/robots.txt](public/robots.txt) allows crawling and points to
[public/sitemap.xml](public/sitemap.xml), which includes the homepage and privacy policy.

[src/index.html](src/index.html) sets the default metadata, Open Graph and Twitter cards, and
WebApplication JSON-LD. All three image references point to `https://snapcopy.cc/social-preview.jpg`,
a 1200 × 630 JPEG. The Twitter card uses `summary_large_image`. If you replace the image, update the
dimensions and alt text in the metadata to match.

The `assets` list in `angular.json` copies `src/favicon.ico`, `src/icon.png`, `src/icon.svg`,
and `src/social-preview.jpg` to the output root, plus the contents of `public/`.
The header uses `icon.svg`, and the browser favicon uses `favicon.ico`.
If you change the public domain, update the HTML metadata, route canonical URL, robots sitemap
URL, sitemap entries, links in `llms.txt`, and the ARD manifest's publisher domain and resource URL
together.

### Android App Links

[public/.well-known/assetlinks.json](public/.well-known/assetlinks.json) associates `snapcopy.cc`
with the Android app `cc.snapcopy.app`. It allows Android to verify the app's existing
`https://snapcopy.cc/download/` links so download QR codes can open the installed app when supported
links are enabled.

Keep the package name and SHA-256 certificate fingerprint aligned with the released Android app.
For Play-distributed builds, use the **App signing key certificate** fingerprint from Play Console.
See [Android's website association requirements](https://developer.android.com/training/app-links/configure-assetlinks).

The existing asset configuration copies the association to
`dist/snap-copy-web/browser/.well-known/assetlinks.json`. Deploy the complete browser output,
including the hidden `.well-known` directory, and merge the exact Nginx location below into the site
configuration. Validate and reload Nginx as described in [Verify and roll back](#verify-and-roll-back).
The public HTTPS URL must return HTTP 200 with `Content-Type: application/json` directly, without
redirects, authentication, or an HTML challenge. The location returns HTTP 404 if the file is missing.

### Agentic Resource Discovery

[public/.well-known/ard.json](public/.well-known/ard.json) describes the browser-based file-sharing
website using the [ARD v0.91 specification](https://github.com/ards-project/ard-spec/blob/main/spec/ard.md).
Agents and registries can discover it at
[https://snapcopy.cc/.well-known/ard.json](https://snapcopy.cc/.well-known/ard.json) or through the
`rel="ard"` link in the HTML head. The manifest contains one `text/html` entry pointing to the
homepage, with file-sharing capabilities and representative search queries. It advertises the
website only; it doesn't publish an API contract or cryptographic trust attestations.

Keep the entry's identifier, `urn:air:snapcopy.cc:website`, stable for this website. Update its
description, capabilities, and queries when the website's behavior changes, and keep 2–5
representative queries. If the public domain changes, update both the identifier's publisher domain
and the entry's URL. Validate the document against the `ArdManifest` definition in the
[official JSON Schema](https://github.com/ards-project/ard-spec/blob/main/spec/schemas/ard-entry.schema.json);
the schema's default root validates a single entry instead of a complete manifest.

The existing asset configuration copies the manifest to
`dist/snap-copy-web/browser/.well-known/ard.json`. All generated HTML entrypoints retain the
discovery link. Deploy the complete browser output and use the Nginx location below to serve the
manifest as JSON, with HTTP 404 if the file is missing.

### LLM content guide

[public/llms.txt](public/llms.txt) publishes a concise Markdown guide at
[https://snapcopy.cc/llms.txt](https://snapcopy.cc/llms.txt), following the
[llms.txt specification](https://llmstxt.org/). It starts with `# Snap Copy` and summarizes the
sharing workflow, file-size limit, temporary storage, and privacy considerations, with links to
public resources. The file supplies context for AI assistants; crawling and indexing settings
remain in `robots.txt` and page metadata.

Keep the guide aligned with the README, privacy policy page, and About and Privacy Policy dialogs
when the service changes. Use absolute public HTTPS URLs and update them if the public domain changes.
Check its Markdown formatting with
`npx --no-install prettier --parser markdown --check public/llms.txt`.

The existing asset configuration copies the guide to `dist/snap-copy-web/browser/llms.txt`. Deploy
the complete browser output and use the Nginx location below to serve the guide as UTF-8 plain
text, with HTTP 404 if the file is missing.

## Build and deployment

`npm run build` writes the production static site to `dist/snap-copy-web/browser/`.
The `postbuild` step runs [validate-csp.mjs](scripts/validate-csp.mjs). It checks all three HTML
entrypoints without rewriting them or creating extra JavaScript files. Angular's small event-replay
and stylesheet-activation scripts stay inline, in their generated execution order, so rendering
doesn't wait for separate startup-script requests. JSON-LD, hydration data, prerendering, and
critical CSS stay intact.

The root element in [src/index.html](src/index.html) has
`ngCspNonce="__SNAP_COPY_CSP_NONCE__"`. Angular copies this placeholder to generated script and style
nonces. The Nginx HTML locations below replace every occurrence with the current response's CSP
nonce. Apply that one-time configuration before deploying this build; serving the placeholder
unchanged under the production CSP blocks the inline scripts. No per-build CSP hashes or Nginx
configuration updates are needed afterward.

Deploy the complete browser output, including all HTML entrypoints, the `privacy-policy` directory,
the generated scripts, and their `.js.map` files. Merge the privacy policy location below into
the Nginx configuration before deploying this page so its HTML receives nonce substitution too.
Direct Angular CLI builds, `npm run watch`, and builds with npm lifecycle scripts disabled skip
validation. Use `npm run build` for releases. `npm start` works without response substitution because
the development server doesn't send the production CSP.

### Production source maps

Production builds generate source maps for the main JavaScript bundle and lazy-loaded chunks.
The JavaScript stays minified, and each bundle's `sourceMappingURL` comment links to its map.
The maps embed the original frontend source text, making it publicly readable after deployment
and available to browser debugging tools and Lighthouse. CSS source maps are disabled.
These settings are configured in [angular.json](angular.json); see
[Angular's source-map options](https://angular.dev/reference/configs/workspace-config#source-map-configuration).

Keep the JavaScript and map files from the same build together. The copy command below includes
the maps, and the Nginx source-map location serves them as JSON. Filenames change between builds,
so use the map URL referenced by the currently deployed bundle when investigating an audit.

### Security contact file

[public/.well-known/security.txt](public/.well-known/security.txt) publishes vulnerability-reporting
details at [https://snapcopy.cc/.well-known/security.txt](https://snapcopy.cc/.well-known/security.txt)
using the [RFC 9116 format](https://www.rfc-editor.org/rfc/rfc9116.html). Send reports in English to
`support@snapcopy.cc`. Angular's existing asset configuration copies the file to
`dist/snap-copy-web/browser/.well-known/security.txt` during the build.

Review the contact details and renew the file before its `Expires` timestamp. Set the new expiry
less than one year into the future, then rebuild and deploy. Update `Canonical` if the public domain
changes. The Nginx example below serves the file as UTF-8 plain text over the site's public HTTPS URL.

### Copy the build

The site deploys to `/var/www/snapcopy/ui` on `ssh.snapcopy.cc`. Run this from a Bash shell at the
repository root after applying the one-time Nginx configuration below. Later releases only
need the static-file copy; they don't need an Nginx edit or reload. Run each command separately and
continue only if it succeeds:

| Task                 | Command                                                                          |
|----------------------|----------------------------------------------------------------------------------|
| Install dependencies | `npm ci`                                                                         |
| Build for production | `npm run build`                                                                  |
| Clear deployed files | `ssh root@ssh.snapcopy.cc 'find /var/www/snapcopy/ui -mindepth 1 -delete'`       |
| Upload the build     | `scp -r dist/snap-copy-web/browser/. root@ssh.snapcopy.cc:/var/www/snapcopy/ui/` |

The SSH command clears everything inside the destination, including hidden files, but keeps the
directory itself. Keep a copy of the previous complete browser build so you can roll back. The site
may be unavailable while these commands replace files. The `browser/.` source copies all build
contents, including the hidden `.well-known` directory; using `browser/*` would skip that directory
in Bash by default.

### Nginx reference configuration

Cloudflare handles public HTTPS and connects to the Nginx HTTPS origin on port 443. The API listens
on `127.0.0.1:3000`. This example extends the origin configuration checked on December 6, 2026 with
the privacy policy page, `robots.txt`, `sitemap.xml`, Android App Links association, ARD manifest,
LLM guide, JavaScript source-map locations, static asset cache rules, and origin compression settings.
The site file is `/etc/nginx/conf.d/snapcopy.conf`, included from the `http` block of
`/etc/nginx/nginx.conf`.
Keep the global `mime.types` include and the origin certificate files shown below. Merge changes
into the existing site configuration, preserving any additional default-server rejection blocks.

```nginx
server {
  listen 443 ssl;
  server_name snapcopy.cc;

  root /var/www/snapcopy/ui;
  index index.html;

  client_max_body_size 100M;

  gzip_comp_level 6;
  gzip_min_length 1024;
  gzip_proxied any;
  gzip_vary on;
  gzip_types application/javascript text/javascript text/css;

  access_log /var/log/nginx/snapcopy-access.log;
  error_log /var/log/nginx/snapcopy-error.log;

  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_certificate /etc/nginx/ssl/snapcopy-origin.pem;
  ssl_certificate_key /etc/nginx/ssl/snapcopy-origin.key;

  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "no-referrer" always;
  add_header Cross-Origin-Resource-Policy "same-origin" always;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'nonce-$request_id' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; media-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';" always;

  location / {
    try_files $uri $uri/ /index.csr.html;
  }

  location = /index.html {
    gzip on;
    expires -1;
    etag off;
    if_modified_since off;
    sub_filter_once off;
    sub_filter '__SNAP_COPY_CSP_NONCE__' $request_id;
    gzip_static off;
    try_files $uri =404;
  }

  location = /index.csr.html {
    gzip on;
    expires -1;
    etag off;
    if_modified_since off;
    sub_filter_once off;
    sub_filter '__SNAP_COPY_CSP_NONCE__' $request_id;
    gzip_static off;
    try_files $uri =404;
  }

  location ~ ^/privacy-policy(?:/index\.html|/)?$ {
    gzip on;
    expires -1;
    etag off;
    if_modified_since off;
    sub_filter_once off;
    sub_filter '__SNAP_COPY_CSP_NONCE__' $request_id;
    gzip_static off;
    try_files /privacy-policy/index.html =404;
  }

  location = /.well-known/security.txt {
    default_type text/plain;
    charset utf-8;
    expires -1;
    try_files $uri =404;
  }

  location = /robots.txt {
    default_type text/plain;
    charset utf-8;
    expires -1;
    try_files $uri =404;
  }

  location = /sitemap.xml {
    types { }
    default_type application/xml;
    expires -1;
    try_files $uri =404;
  }

  location = /llms.txt {
    default_type text/plain;
    charset utf-8;
    expires -1;
    try_files $uri =404;
  }

  location = /.well-known/ard.json {
    default_type application/json;
    expires -1;
    try_files $uri =404;
  }

  location = /.well-known/assetlinks.json {
    types { }
    default_type application/json;
    expires -1;
    try_files $uri =404;
  }

  location ~ "^/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css)$" {
    gzip on;
    expires 1y;
    try_files $uri =404;
  }

  location ~ "^/media/[^/]+-[A-Za-z0-9_-]{8}\.(?:woff2?|ttf|otf|eot|svg|png|jpe?g|gif|webp|avif)$" {
    expires 1y;
    try_files $uri =404;
  }

  location ~ ^/(?:favicon\.ico|icon\.(?:png|svg)|social-preview\.jpg)$ {
    expires -1;
    try_files $uri =404;
  }

  location ~ ^/[^/]+\.js\.map$ {
    types { }
    default_type application/json;
    try_files $uri =404;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:3000/;
    proxy_http_version 1.1;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    proxy_request_buffering off;
    proxy_buffering off;

    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
  }
}
```

The homepage and privacy policy serve their prerendered HTML, and direct download URLs get the client
shell. The trailing slash on `proxy_pass` strips `/api/` before forwarding requests. The upload body limit,
disabled buffering, and timeouts support file transfers. API responses keep the backend's cache
headers.

`expires -1` gives all HTML files and the metadata files (`security.txt`, `robots.txt`, `sitemap.xml`,
`llms.txt`, `ard.json`, and `assetlinks.json`) `Cache-Control: no-cache` so clients revalidate after
deployment. All HTML locations disable ETags and modification-date validation so a conditional
request receives a fresh HTTP 200 response, keeping the CSP nonce and HTML together.
The HTML locations replace all nonce placeholders with `$request_id`, matching the CSP header.
Nginx's substitution filter defaults to `text/html`; `gzip_static off` prevents precompressed HTML
from bypassing substitution. Ordinary response gzip can remain enabled. The deployed Nginx build
includes `--with-http_sub_module`; retain that module when upgrading. See the
[Nginx substitution filter reference](https://nginx.org/en/docs/http/ngx_http_sub_module.html).
Keep Cloudflare caching disabled for HTML; cache rules must not override this behavior or the
metadata files' revalidation policy. The exact locations for these metadata files return HTTP 404
if the corresponding file is missing instead of falling back to the Angular client shell.

The JavaScript source-map location serves root-level `.js.map` files as `application/json` and
returns HTTP 404 when a map is missing. See the
[Nginx types reference](https://nginx.org/en/docs/http/ngx_http_core_module.html#types).

Keep security headers at server level. Under Nginx's default inheritance rules, a location with its
own `add_header` directives won't inherit the server's headers. Using `always` includes the headers
on error responses too. See the [Nginx headers reference](https://nginx.org/en/docs/http/ngx_http_headers_module.html).

### Origin compression

Gzip is enabled only for the HTML entrypoints and hashed JavaScript/CSS assets. Nginx always
includes `text/html` among its gzip types; the explicit types cover JavaScript and CSS. Level 6
balances compression and CPU work, and responses smaller than 1 KiB are skipped. `gzip_proxied any`
permits compression when a proxy supplies a `Via` header, while `gzip_vary on` adds
`Vary: Accept-Encoding`. See the [Nginx gzip reference](https://nginx.org/en/docs/http/ngx_http_gzip_module.html).

HTML nonce substitution runs before response compression. Keep `gzip_static off` on all HTML
locations so precompressed files cannot bypass substitution. API, media, and metadata locations
keep their existing behavior.

This reduces transfer from Nginx to Cloudflare for fresh HTML and static asset cache misses.
Cloudflare still chooses the browser-facing encoding separately. Apply the configuration once
using the validation and reload steps below; no application rebuild or per-release configuration
update is required. The JavaScript bundle size and HTML-to-JavaScript dependency remain unchanged.

### Static asset caching

Production builds already use `outputHashing: "all"`. The cache rules match the generated
eight-character hashes, including mixed-case chunk names, in root-level JavaScript/CSS and
font/image filenames under `/media/`. `expires 1y` sends `Cache-Control: max-age=31536000` and an
`Expires` date one year ahead. Browsers can reuse these assets on repeat visits; content changes
produce new filenames. Never overwrite a hashed asset with different content at the same URL.
Missing matched assets return HTTP 404 without a long cache lifetime or the Angular client shell.

The fixed filenames `favicon.ico`, `icon.png`, `icon.svg`, and `social-preview.jpg` use
`expires -1`, which sends `Cache-Control: no-cache`. Browsers can store them but must revalidate
before reuse, allowing updates at the same URL; an unchanged image can return HTTP 304. HTML keeps
its separate fresh-response policy so CSP nonces match. Source-map handling and backend API cache
headers remain unchanged. Using `expires` in these locations preserves all six server-level
security headers on Nginx 1.20.1.

Keep Cloudflare's Browser Cache TTL set to **Respect Existing Headers** and retain the HTML and
API cache exclusions. A broad cache rule must not override the revalidation policies. Existing
Cloudflare copies may still carry their old cache headers after an Nginx reload; purge the affected
static asset URLs once, then check those exact public URLs again. Purging Cloudflare does not clear
copies already in visitors' browsers. See [Cloudflare's cache TTL guidance](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/)
and [purging by URL](https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/).

These are server configuration changes; applying them does not require rebuilding or recopying
the Angular application. The [Lighthouse cache-lifetime insight](https://developer.chrome.com/docs/performance/insights/cache)
expects at least 30 days for cacheable subresources. This policy gives hashed assets a year while
keeping fixed-name resources current. Third-party resources retain their provider's cache policy.

### CSP compatibility

The CSP allows same-origin JavaScript and the Cloudflare analytics origins listed above. The
postbuild validator requires the nonce placeholder on the root and executable inline scripts,
including scripts inside templates. It rejects fixed or mismatched nonces, inline event handlers,
JavaScript URLs, and unsupported script types. It doesn't change HTML bytes or script timing.
`style-src 'unsafe-inline'` allows prerendered and runtime Angular/Optimus styles. The image rules
allow upload previews and generated images, and `media-src data:` supports the fallback that keeps
the device awake. See [Angular's CSP guidance](https://angular.dev/best-practices/security#content-security-policy).

Cloudflare JavaScript Detections adds an inline bot-check script after the build output leaves
the origin. The CSP includes `'nonce-$request_id'`: Nginx supplies a new nonce for each response,
substitutes it into the Angular HTML, and Cloudflare reads the CSP
response header and attaches that nonce to the scripts it injects. Keep bot checks enabled and
deliver the CSP as an HTTP header, as described in
[Cloudflare's CSP guidance](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/#if-you-have-a-content-security-policy-csp).

The nonce source was verified against the deployed OpenSSL-enabled Nginx 1.20.1 build, whose
[`$request_id` implementation](https://github.com/nginx/nginx/blob/release-1.20.1/src/http/ngx_http_variables.c#L2054)
uses 16 OpenSSL-generated random bytes, encoded as hexadecimal. Recheck the nonce generator when
changing the Nginx version or build. Never replace the response nonce with a fixed value or copy
the script hash from a console error: Cloudflare's injected script changes between requests.

Application bundles remain external files; only the tiny generated startup scripts stay inline.
Normal releases deploy the complete validated browser output. Nginx generates nonces at request
time; the build stores only the placeholder. Apply the substitution configuration once before
deploying the first build that uses it. The same configuration also serves previous builds with
external startup scripts, so restoring an earlier complete build doesn't require a configuration
change. HSTS takes effect on public HTTPS responses. Configure the public HTTP-to-HTTPS redirect
and edge TLS in Cloudflare, and retain HTTPS between Cloudflare and the origin.

### Verify and roll back

Before changing the Nginx configuration, keep a backup somewhere that won't match the
`conf.d/*.conf` include pattern. Check the configuration and reload it on the server:

```bash
nginx -t && systemctl reload nginx
```

After deployment, check the public responses from a Bash shell:

```bash
for path in / /index.html /index.csr.html /privacy-policy /privacy-policy/ /privacy-policy/index.html /download/deployment-check /social-preview.jpg /api/deployment-check; do
  curl --silent --show-error --max-time 30 --dump-header - --output /dev/null "https://snapcopy.cc$path"
done
```

The first seven paths should return HTTP 200 with HTML and `Cache-Control: no-cache`. The preview
should return HTTP 200 as `image/jpeg` with `Cache-Control: no-cache`, and the API check should return
HTTP 404. Check that all six security headers are present, including on the API error. The sample
download URL checks the client shell, so you don't need an existing file group.

Check the origin directly with both `Accept-Encoding: gzip` and `Accept-Encoding: identity`.
HTML and hashed JavaScript/CSS responses over 1 KiB should return `Content-Encoding: gzip` for the
gzip request and no content encoding for identity; both should include `Vary: Accept-Encoding`.
Decompress the responses before comparing them: asset bytes must match, and HTML should differ
only in its per-response nonce. Confirm the nonce matches the CSP header in each response and that
the existing cache and security headers remain present. A Cloudflare cache hit does not test
origin compression; public responses may use gzip, Brotli, or Zstandard.

Check the cache rules using the same browser build that is currently deployed:

```bash
browser_dir=dist/snap-copy-web/browser
for asset in "$browser_dir"/*.js "$browser_dir"/*.css "$browser_dir"/media/*; do
  asset_path=${asset#"$browser_dir"/}
  curl --fail --silent --show-error --max-time 30 --dump-header - --output /dev/null \
    "https://snapcopy.cc/$asset_path"
done

for path in /favicon.ico /icon.png /icon.svg /social-preview.jpg /missing-00000000.js /media/missing-00000000.woff2; do
  curl --silent --show-error --max-time 30 --dump-header - --output /dev/null "https://snapcopy.cc$path"
done
```

Each generated JavaScript, CSS, and media asset should return HTTP 200 with its correct MIME type,
`Cache-Control: max-age=31536000`, and all six security headers. The four fixed-name images should
return HTTP 200 with `Cache-Control: no-cache`. The two missing assets should return HTTP 404 with
the security headers, without a long cache lifetime or the Angular client shell. Check a mixed-case
chunk name as well as the main bundle. Repeat an image request with its ETag in `If-None-Match`;
an unchanged image may return HTTP 304 and must keep its revalidation policy.

Compare origin responses with the public responses before and after purging the affected URLs in
Cloudflare. A fresh query-string URL can help diagnose a stale edge copy, but verify the canonical
URL before declaring the rollout complete. With browser caching enabled in DevTools, visit the
homepage twice and confirm that hashed assets come from memory or disk cache on the second visit.
Rerun Lighthouse after the purge and confirm first-party hashed assets no longer appear under **Use efficient cache lifetimes**; inspect any remaining provider-controlled resources separately.

Fetch each HTML path twice and confirm the `script-src` nonce changes between responses. HTML
should have no ETag and should remain uncached at Cloudflare (`DYNAMIC` or `BYPASS`, not `HIT`).
Inspect each response body too: no `__SNAP_COPY_CSP_NONCE__` should remain, and the root's
`ngCspNonce` and every executable inline script's nonce should match that response's CSP header.
Check compressed responses with `curl --compressed` as well as uncompressed responses.
Repeat an HTML request with its previous `Last-Modified` value in `If-Modified-Since`; it should
return HTTP 200 with a fresh nonce and body, rather than HTTP 304.

In a fresh browser session, inspect the bot-check script under `/cdn-cgi/challenge-platform/` and
confirm its nonce matches the page's CSP response header. When inspecting a script through the
DOM, use its `.nonce` property. Check that no inline-script CSP violation occurs on the homepage,
privacy policy page, or a direct download URL, and that the app still renders and responds to controls.
The privacy policy's raw HTML should include its title, policy sections, and canonical URL even
before JavaScript runs. Opening and closing the Privacy Policy dialog on this page should preserve
the page and URL.

Check the security contact file's headers and contents too:

```bash
curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/.well-known/security.txt
```

Expect HTTP 200, `Content-Type: text/plain; charset=utf-8`, `Cache-Control: no-cache`, and the same
six security headers. The body should match `public/.well-known/security.txt`, with
`Contact: mailto:support@snapcopy.cc`, English as the preferred language, the public HTTPS URL as
`Canonical`, and an `Expires` timestamp in the future.

Check the crawler metadata files:

```bash
curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/robots.txt

curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/sitemap.xml
```

Both should return HTTP 200, `Cache-Control: no-cache`, and the same six security headers.
`/robots.txt` should have `Content-Type: text/plain; charset=utf-8`, and `/sitemap.xml` should have
`Content-Type: application/xml`. Their bodies should match `public/robots.txt` and
`public/sitemap.xml`, including the sitemap URL in the robots file and the homepage in the sitemap.

In a local or staging Nginx deployment, check each URL with its file absent from the document root.
Repeat the requests without `--fail` to inspect the error responses: each should return HTTP 404
without the Angular client shell. Restore both files and confirm that the URLs return their
respective plain-text and XML contents again.

Check the LLM content guide:

```bash
curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/llms.txt
```

Expect HTTP 200, `Content-Type: text/plain; charset=utf-8`, `Cache-Control: no-cache`, and the same
six security headers. The body should match `public/llms.txt` and start with the Markdown heading
`# Snap Copy`. Rerun the [Lighthouse llms.txt audit](https://developer.chrome.com/docs/lighthouse/agentic-browsing/llms-txt)
against the deployed site. In a local or staging Nginx deployment, also test with the guide absent
from the document root: `/llms.txt` must return HTTP 404 without the Angular client shell. Restore
the file and confirm that the same URL returns the Markdown guide again.

Check the ARD manifest and HTML discovery link:

```bash
curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/.well-known/ard.json

curl --fail --silent --show-error --max-time 30 https://snapcopy.cc/
```

The manifest should return HTTP 200, `Content-Type: application/json`, `Cache-Control: no-cache`,
and the same six security headers. Its JSON body should match `public/.well-known/ard.json`, with
one entry pointing to `https://snapcopy.cc/`. Confirm that the homepage's HTML head contains a
`link` with `rel="ard"`, `type="application/json"`, and `href="/.well-known/ard.json"`. Check the link
in `index.csr.html` too. Repeat the manifest request with its ETag in `If-None-Match`; an unchanged
file may return HTTP 304, while a changed manifest must return HTTP 200 with the new content.

In a local or staging Nginx deployment, also test with the manifest absent from the document root:
`/.well-known/ard.json` must return HTTP 404, with no Angular client shell. Restore the file and
confirm that the same URL returns JSON again.

Check the Android App Links association:

```bash
curl --fail --silent --show-error --max-time 30 --include https://snapcopy.cc/.well-known/assetlinks.json
```

Expect HTTP 200 directly, `Content-Type: application/json`, `Cache-Control: no-cache`, and the same
six security headers. The JSON body should match `public/.well-known/assetlinks.json`, including
the package name, relation, and certificate fingerprint. Keep redirect following disabled so a
redirect cannot hide a broken association. If Cloudflare serves a stale response, purge this exact
URL and check it again.

In a local or staging Nginx deployment, also test with the association absent from the document
root. Repeat the request without `--fail`: it must return HTTP 404 without the Angular client
shell. Restore the file and confirm that the same URL returns JSON again.

On Android 12 or newer, install a build signed with the certificate listed in the association and
request verification:

```bash
adb shell pm verify-app-links --re-verify cc.snapcopy.app

adb shell pm get-app-links cc.snapcopy.app
```

Allow time for the device to fetch the association, then repeat `get-app-links` and confirm that
`snapcopy.cc` reports `verified`. With **Open supported links** enabled, scan a new download QR
code with the app closed, then scan another with the app open. Both should open the corresponding
transfer in SnapCopy. On a device without the app, confirm that the QR link opens the browser
download page. See [Android's App Links verification guide](https://developer.android.com/training/app-links/verify-applinks).

Check the JavaScript source maps using the same local build that was deployed:

```bash
for map_path in dist/snap-copy-web/browser/*.js.map; do
  curl --fail --silent --show-error --max-time 30 --dump-header - --output /dev/null \
    "https://snapcopy.cc/${map_path##*/}"
done

curl --silent --show-error --max-time 30 --dump-header - --output /dev/null \
  https://snapcopy.cc/nonexistent-source-map.js.map
```

Each generated map should return HTTP 200, `Content-Type: application/json`, and the same six
security headers. The nonexistent map should return HTTP 404 without the Angular client shell.
In Chrome DevTools, confirm that the main bundle and lazy-loaded chunks load their maps and show
the original source text. Run a fresh Lighthouse audit and check that it reports no missing maps
or missing `sourcesContent` entries for these bundles.

Check that the homepage renders before JavaScript runs and that a direct download URL starts with
the client shell. Use test data to check hydration, dialogs, QR sharing, previews, uploads,
downloads, and support. Look for CSP or hydration errors in the console. With application JavaScript
delayed, click a prerendered control and confirm it takes effect once after hydration. Confirm the
full stylesheet activates, dialogs still work, and the page keeps its initial appearance. A cold
Lighthouse run should no longer show requests for the former `inline-*.js` startup files.

To roll back an app release, restore its complete processed browser output. You only need to
reload Nginx if its configuration changes. If needed, restore the previous configuration and
check that it's valid before reloading. For a cache-policy rollback, restore the saved Nginx site
configuration, run `nginx -t`, and reload only if it passes. Purge affected Cloudflare URLs again
and verify their public headers. A rollback cannot shorten cache lifetimes already stored in
visitors' browsers; changed asset content must continue to use new hashed filenames.

## Privacy Policy

The [Snap Copy Privacy Policy](PRIVACY.md) explains who can access shared files, how long
Snap Copy stores them, and how it handles support messages.

## License

Snap Copy Web is licensed under the [MIT License](LICENSE).

Copyright (c) 2026 Ricardo Saracino.

Third-party dependencies retain their own licenses and copyright notices. The application license
does not change the ownership or licensing of files uploaded through Snap Copy.
