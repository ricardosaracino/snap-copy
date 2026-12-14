import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'privacy-policy', renderMode: RenderMode.Prerender },

  { path: 'download/:uuid', renderMode: RenderMode.Client },
  { path: '**', renderMode: RenderMode.Client },
];
