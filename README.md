# SnapCopy

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.2.5.

## Deployment

On your local development machine, inside your Angular project:

```bash
npm ci
npm run build
scp -r dist/snap-copy/browser/* root@snapcopy.duckdns.org:/var/www/snapcopy/ui/
```

Deploy the complete browser output, including both `index.html` and `index.csr.html`. The homepage
is prerendered into `index.html`; download links render in the browser using `index.csr.html`.

### Production routing

In the existing `server` block in `/etc/nginx/conf.d/snapcopy.conf`, use the following UI routing
alongside the existing `/api/` proxy configuration:

```nginx
root /var/www/snapcopy/ui;
index index.html;

location / {
  try_files $uri $uri/ /index.csr.html;
}

location = /index.html {
  add_header Cache-Control "no-cache";
}

location = /index.csr.html {
  add_header Cache-Control "no-cache";
}
```

This serves the prerendered homepage at `/` and the client shell for `/download/:uuid` and other
client routes. Falling back to `/index.html` instead would briefly display the homepage before
Angular loads the requested route. Both HTML files must use `no-cache` so browsers revalidate them
after deployments.

Before changing the server configuration, save a backup outside the `/etc/nginx/conf.d/*.conf`
include pattern. After editing, run these commands on the server to validate and reload Nginx:

```bash
nginx -t && systemctl reload nginx
```

Verify that `/` still returns the homepage and that a direct download URL returns the client shell
without homepage content before JavaScript runs. If validation or verification fails, restore the
backup, validate it, and reload Nginx again.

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
