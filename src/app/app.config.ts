import { provideHttpClient, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { provideOptimus } from '@openng/optimus-ui/config';
import { routes } from './app.routes';
import { PageSeoStrategy } from './page-seo';
import { appTheme } from './theme';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withXhr()),
    provideClientHydration(),

    provideRouter(routes),
    { provide: TitleStrategy, useExisting: PageSeoStrategy },

    provideOptimus({
      theme: {
        preset: appTheme,
        options: {
          darkModeSelector: '.app-dark',
          cssLayer: {
            name: 'optimus',
            order: 'theme, base, optimus, components, utilities',
          },
        },
      },
    }),
  ],
};
