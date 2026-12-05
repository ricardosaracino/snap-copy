# SnapCopy

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.2.5.

## Dependency installation

Use npm 11.16.0, as specified by `packageManager` in `package.json`, and install the locked dependencies:

```bash
npm ci
```

The committed `allowScripts` policy in `package.json` approves install scripts for all current and
future versions of these build dependencies:

- `@parcel/watcher`: native file watching used by Angular's build tools and Sass.
- `esbuild`: the platform-specific build binary used by Angular and Vitest.
- `lmdb`: the native database used by Angular's build cache.
- `msgpackr-extract`: native serialization acceleration used through `lmdb`.

Normal installs use these approvals automatically. npm 11.16.0 warns about unreviewed install
scripts but still runs them by default. If a new package triggers a warning, list pending reviews
without changing the policy:

```bash
npm approve-scripts --allow-scripts-pending
```

Review the listed package's install scripts, then approve the intended package, replacing
`package-name` below with its name:

```bash
npm approve-scripts --no-allow-scripts-pin package-name
```

`--no-allow-scripts-pin` extends the approval to future versions of that package. Commit the updated
`package.json` so other developers and CI use the same policy. Newly introduced packages need their
own review. See the [npm approval documentation](https://docs.npmjs.com/cli/v11/commands/npm-approve-scripts/).

## Deployment

On your local development machine, inside your Angular project:

```bash
npm ci
npm run build

ssh root@ssh.snapcopy.cc 'cd /var/www/snapcopy/ui && find . -mindepth 1 -delete'
scp -r dist/snap-copy/browser/* root@ssh.snapcopy.cc:/var/www/snapcopy/ui/
```

The SSH command clears all contents of `/var/www/snapcopy/ui`, including hidden files, while
preserving the directory itself. Each command runs only if the preceding command succeeds.

Deploy the complete browser output, including both `index.html` and `index.csr.html`. The homepage
is prerendered into `index.html`; download links render in the browser using `index.csr.html`.

Always deploy from `npm run build`. Its `postbuild` step moves executable inline scripts into
content-hashed `inline-*.js` files alongside the other browser assets. Copy those files too; the
command above includes them. Direct `ng build`, `npm run watch`, and builds with npm lifecycle
scripts disabled do not run this step and are not suitable for deployment with the CSP below.

### Production Nginx configuration

Cloudflare serves public HTTPS traffic in front of an HTTP-only Nginx 1.20.1 origin. Use the
following complete site configuration for `/etc/nginx/conf.d/snapcopy.conf`, which is included
from the existing `http` block in `/etc/nginx/nginx.conf`. Keep the global `mime.types` include
so that stylesheets, scripts, and other static assets retain their correct content types.

```nginx
server {
  listen 80;
  server_name snapcopy.cc;

  root /var/www/snapcopy/ui;
  index index.html;

  client_max_body_size 100M;

  access_log /var/log/nginx/snapcopy-access.log;
  error_log /var/log/nginx/snapcopy-error.log;

  add_header Strict-Transport-Security "max-age=31536000" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "no-referrer" always;
  add_header Cross-Origin-Resource-Policy "same-origin" always;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; media-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';" always;

  location / {
    try_files $uri $uri/ /index.csr.html;
  }

  location = /index.html {
    expires -1;
    try_files $uri =404;
  }

  location = /index.csr.html {
    expires -1;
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

This serves the prerendered homepage at `/` and the client shell for `/download/:uuid` and other
client routes. Falling back to `/index.html` instead would briefly display the homepage before
Angular loads the requested route. Both HTML files must use `no-cache` so browsers revalidate them
after deployments.

`expires -1` supplies `Cache-Control: no-cache` and an expiration date in the past. It also lets
the security headers inherit from the server block. On Nginx 1.20.1, adding any `add_header`
directive inside a location suppresses all inherited `add_header` directives, even those with
`always`. Keep these headers at server level; `always` includes them on error responses as well.
See the [Nginx headers module documentation](https://nginx.org/en/docs/http/ngx_http_headers_module.html).

The trailing slash on `proxy_pass` removes the `/api/` prefix before forwarding requests to the
API. The body limit, forwarding headers, disabled request/response buffering, and timeouts retain
the existing upload and download behavior. API cache headers continue to come from the upstream.

#### Security header compatibility

The post-build step externalizes Angular's hydration, event-replay, and CSS-loading scripts while
preserving their positions and execution order. JSON-LD metadata and Angular's JSON hydration data
stay in the HTML. Prerendering and critical CSS remain enabled. The current homepage loads three
small extra JavaScript files; the client shell loads one of those same files.

`script-src` permits same-origin JavaScript and the named Cloudflare analytics host. It does not
permit inline JavaScript, `data:` scripts, or `unsafe-eval`, and `object-src 'none'` blocks plugins.
The build fails if inline handlers, JavaScript URLs, or unsupported inline script constructs are
found. `style-src 'unsafe-inline'` remains necessary for prerendered styles and Angular/Optimus
runtime styles; it does not grant permission to execute inline JavaScript. See
[MDN's script source documentation](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src).

The CSP contains no release-specific hashes or nonces. Once the configuration above is applied,
ordinary deployments only copy the build output and do not require an Nginx reload.

Same-origin API connections and fonts remain permitted. Image sources include `blob:` for upload
previews and `data:` images; `media-src data:` supports the sleep-prevention video's fallback
during bulk downloads. The Cloudflare script and connection sources preserve analytics, including
same-origin `/cdn-cgi/rum` requests. See
[Cloudflare's CSP requirements](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/content-security-policies/).

`X-Frame-Options: DENY` and `frame-ancestors 'none'` prevent framing the app. `no-referrer` avoids
sending download-link identifiers in the `Referer` header, and the resource policy limits
cross-origin embedding. `nosniff` tells browsers to respect declared content types.

HSTS is honored when browsers receive the header on public HTTPS responses through Cloudflare;
it is ignored over HTTP. It upgrades future visits after a browser has learned the policy, but
does not replace an HTTP-to-HTTPS redirect for first visits. The redirect finding remains
unresolved by this configuration. HSTS applies only to this host: `includeSubDomains` and
`preload` are intentionally omitted. These headers do not change Cloudflare settings or add TLS
to the origin.

#### Apply and verify

Updating this README does not change the running server. For the initial rollout, first deploy
the complete processed output from `npm run build` while the existing CSP is still active. Then
apply the configuration above. Before changing the server configuration, save a backup outside
the `/etc/nginx/conf.d/*.conf` include pattern and retain the previous browser build for rollback.
After editing, run these commands on the server to validate and reload Nginx once:

```bash
nginx -t && systemctl reload nginx
```

Subsequent application deployments need no reload unless the Nginx configuration itself changes.

From the server or another Bash shell, check the public responses after deployment:

```bash
for path in / /index.html /index.csr.html /download/security-header-check /api/security-header-check; do
  curl --silent --show-error --max-time 30 --dump-header - --output /dev/null "https://snapcopy.cc$path"
done
```

The first four requests should return HTTP 200 with HTML; the last should return an API HTTP 404.
Confirm that all six security headers above appear on each response, including the 404, and that
the HTML responses have `Cache-Control: no-cache`. The sample download route checks the client
shell and does not require an existing file group.

Verify that `/` still returns the homepage and that a direct download URL returns the client shell
without homepage content before JavaScript runs. In a browser, check hydration, styling, dialogs,
QR sharing, image previews, and uploads/downloads using a test group. Check bulk downloads on a
browser without Wake Lock support to exercise the sleep-prevention video. Inspect the browser
console for CSP violations that block these features. Confirm that `inline-*.js` requests return
JavaScript with an appropriate content type, and that an unapproved inline script is blocked.

After deployment, rerun the [Observatory scan](https://developer.mozilla.org/en-US/observatory/analyze?host=snapcopy.cc)
and confirm that the unsafe-script CSP finding is resolved. Inline styles and the missing HTTP
redirect remain limitations; no particular grade is guaranteed. If the initial rollout fails,
restore the previous CSP, validate it, and reload Nginx before restoring an older browser build
that still contains inline scripts. Later processed builds can be rolled back by copying their
complete browser output without changing the CSP.

## Development server

To start a local development server, run:

```bash
npm start
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## API client

`Api` in `src/app/api/api.ts` provides the file transfer and support email operations used by the app,
following `snap-copy-api/openapi.yaml`. Request and response types are exported from `src/app/api/api.models.ts`.
Inject the shared client into a component or service to use these operations:

| Method                                  | Result                                                                                        |
|-----------------------------------------|-----------------------------------------------------------------------------------------------|
| `uploadFileEvents(uuid, file)`          | `Observable<HttpEvent<UploadFileResponse>>` containing upload progress and the final response |
| `listFiles(uuid)`                       | `Observable<ListFilesResponse>` containing file metadata, or an empty `files` array           |
| `downloadFileEvents(uuid, encFilename)` | `Observable<HttpEvent<Blob>>` containing download progress and the final response             |
| `deleteFile(uuid, encFilename)`         | `Observable<void>` emitting `undefined` after deletion succeeds                               |
| `sendSupportEmail(request)`             | `Observable<SendSupportEmailResponse>` containing `{ sent: true }` after SMTP acceptance      |

For example, within an Angular injection context:

```typescript
import { inject } from '@angular/core';
import { Api } from './api/api';

const api = inject(Api);
api.listFiles('your-group').subscribe(({ files }) => console.log(files));
```

Requests are sent when their Observables are subscribed to. Pass the same original, nonempty
grouping identifier to every file operation; it can be any string and does not have to be a UUID.
The client URL-encodes it as one path segment. Pass `encFilename` tokens returned by upload or listing
directly to `downloadFileEvents` or `deleteFile`; do not decode or
Base64URL-encode them again. The separate `filename` field is the original UTF-8 display name,
including its extension.

File listings contain `encFilename`, `filename`, `size`, and `thumbnailUrl` for each file, in the order
returned by the server. `size` is the current original file size in bytes, including zero for an empty
file. `thumbnailUrl` is null when no preview is available.

Uploads accept a browser `File`, including an empty file, and preserve its original filename.
The client sends the multipart field `file` and lets the browser supply the multipart boundary.
`uploadFileEvents` exposes upload progress and requires an HttpClient configured with `withXhr()`.
Uploading the same filename to the same group replaces the stored file. Download responses retain
`Content-Disposition` (including Unicode `filename*`) and `Content-Length`; the caller handles
saving the Blob and choosing the attachment name.

The download page uses [downloadSignal](src/app/download/download-signal.ts) to coordinate transfers.
`downloadAll()` downloads files oldest first, from the bottom of the displayed list upward, while rows
retain the order returned by the server. Files download one at a time, with a 250 ms pause between
attempts after either success or failure. A failed file does not stop the remaining downloads.

`downloadFileEvents` exposes download progress. The download page displays file sizes and
weights overall progress by each file's listed size, using event totals when available to measure
each transfer's fraction. Progress reaches 100% only after all transfers succeed. Overlapping
downloads share progress; starting another download while idle resets it. Failed downloads remain
retryable on their own rows.

Thumbnail URLs are stable and the server sends `Cache-Control: no-store`. File listings return
`thumbnailUrl` unchanged. The download page resolves it against the configured API base URL and
loads previews directly through image elements, such as `/api/thumbnail/...` with the default
development proxy. Only the resolved `thumbnailSrc` is kept in download state.

`deleteFile` sends a bodyless DELETE request and emits `undefined` before completing after HTTP 204.
Missing files, including repeated deletions, return HTTP 404 and propagate as errors.

Errors propagate as Angular `HttpErrorResponse` values. Upload, listing, deletion, and email error
bodies contain `statusCode`, `message`, and an optional `error` string. Download errors can contain
that JSON as a Blob because the request uses `responseType: 'blob'`; callers displaying an error
message should read and parse that Blob.
The client does not require authentication.

### Support email

`sendSupportEmail` posts a `SendSupportEmailRequest` containing `from`, `subject`, and `body` to
`/mail`, using the same API base URL as file operations. All three fields are required strings:
`from` is a single email address, and `subject` and `body` must contain non-whitespace text.
The server trims `from` and `subject`, preserves message whitespace and line breaks, and handles
HTML escaping. Send raw text without URL-encoding or HTML-encoding it.

```typescript
api
  .sendSupportEmail({
    from: 'user@example.com',
    subject: 'Upload issue',
    body: 'My upload failed.\nPlease help.',
  })
  .subscribe(({ sent }) => console.log(sent));
```

The server controls the sending address and support recipient; `from` becomes the reply address.
A successful response is `{ sent: true }`, meaning the SMTP server accepted the message; it does not
confirm inbox delivery. Invalid input returns HTTP 400, and SMTP failures return HTTP 502. The client
does not retry email requests automatically.

The Support dialog uses [emailSignal](src/app/email/email-signal.ts) to track sending state and
prevent overlapping attempts. Its reactive form keeps the current inputs after a failure for a
manual retry. Closing resets all fields to empty. Success closes the dialog and shows a confirmation
toast after the send result confirms acceptance.

### API base URL

Set `API_BASE_URL` in the repository-root `.env` file or in your shell before starting or building.
If `.env` does not exist, copy `.env.example` to `.env`. The default is:

```dotenv
API_BASE_URL=/api
```

Shell values take precedence over `.env`; if neither supplies a value, `/api` is used. An explicitly
empty value uses the current origin's root endpoints. Trailing slashes are removed when constructing
request URLs. The injectable `API_BASE_URL` token in `src/app/api/api-base-url.ts` can also be
overridden in tests or application providers.

`npm start`, `npm run build`, and `npm run watch` load the value through the local Node launcher and
Angular's build-time `define` option. The URL becomes part of the browser JavaScript, so restart the
development server or rebuild the application after changing it. Direct `ng` commands and unit
tests use the `/api` default configured in `angular.json`; they do not read `.env` automatically.

For example, build for a deployment with a reverse proxy mounted at `/files-api` from PowerShell:

```powershell
$env:API_BASE_URL = '/files-api'
npm run build
```

For local development, run the API at `http://localhost:3000` and keep `API_BASE_URL=/api`.
`proxy.conf.json` forwards `/api/**` from the Angular development server to that API and removes
the `/api` prefix. If you change the local API mount or upstream address, update the proxy
configuration and restart the development server.

The API does not enable CORS. Production hosting must provide a same-origin API or reverse proxy;
the Angular development proxy is not included in production builds. An absolute base URL is
supported, but it must still satisfy the browser's same-origin/CORS requirements.

Run the environment launcher's tests with:

```bash
npm run test:config
```

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Styling and components

Tailwind CSS 4 and `@openng/optimus-ui-tailwindcss` are imported through `src/tailwind.css`, which
Angular loads before `src/styles.scss`. Tailwind's default Preflight is enabled. Keep Tailwind
configuration, such as `@theme` and `@utility`, in this CSS entry; use global and component SCSS
files for Sass variables, mixins, and styles that utilities do not cover. Prefer Tailwind utilities
directly in Angular templates for layout, spacing, typography, colors, and interaction states; put
component host layout classes in the decorator's `host` metadata. Use complete utility names instead
of constructing them with string concatenation.

Optimus UI uses the Aura-derived preset in `src/app/theme.ts`, with fuchsia as the primary palette.
The app stays dark through the `app-dark` class on the root HTML element. Optimus and Tailwind's
`dark` variant use this same selector, and global styles set `color-scheme: dark` with background
and text fallbacks for the initial render.

Import individual standalone components, such as `Button` from `@openng/optimus-ui/button`, into the
components that use them. The Tailwind extension exposes the theme's semantic colors through
utilities such as `bg-primary` and `text-muted-color`.

The shared CSS layer order is `theme, base, optimus, components, utilities`, allowing Tailwind
utilities to override Optimus component styles. Unlayered custom SCSS takes precedence over layered
styles. Keep the layer order in the Tailwind entry and Optimus provider aligned.

See the [Optimus UI setup guide](https://optimus.openng.org/installation) and
[Tailwind integration guide](https://optimus.openng.org/tailwind) for component usage and theming.

## Building

To build the project run:

```bash
npm run build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
npm test
```

## Linting

Check TypeScript, external and inline Angular templates, Tailwind class correctness, and CSS/SCSS:

```bash
npm run lint
```

Run either linter separately:

```bash
npm run lint:app
npm run lint:styles
```

Apply supported ESLint and Stylelint fixes:

```bash
npm run lint:fix
```

ESLint rules are configured in `eslint.config.js`, including template accessibility and Tailwind
checks for conflicting or concatenated classes. Unknown-class checking is disabled so component
SCSS classes remain valid. Stylelint uses `.stylelintrc.json` with recommended SCSS rules, support
for Tailwind directives, and allowance for empty component stylesheets. Prettier handles formatting.

## Formatting

Format source, configuration, and documentation files with Prettier:

```bash
npm run format
```

Check formatting without changing files:

```bash
npm run format:check
```

Prettier inherits two-space indentation from `.editorconfig`. The `.prettierrc` configuration uses
Angular CLI defaults: a 100-character print width, single quotes, and the Angular HTML parser. It
also matches the editor's semicolons, brace spacing, and multiline trailing commas. Other defaults
include LF line endings and preserved Markdown prose wrapping.

Generated output, caches, and the npm lockfile are excluded through `.prettierignore`; Git ignore
rules are also honored. Import sorting, import merging, and mandatory control-flow braces remain
editor or manual conventions.

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
