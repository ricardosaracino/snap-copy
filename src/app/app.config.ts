import { provideHttpClient, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideOptimus } from '@openng/optimus-ui/config';
import { routes } from './app.routes';
import { appTheme } from './theme';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withXhr()),
    provideRouter(routes),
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
