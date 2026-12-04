import { Routes } from '@angular/router';
import { PageSeo } from './page-seo';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Send Files to Your Phone with a QR Code | SnapCopy',
    data: {
      seo: {
        description: 'Send files from your computer to your phone with a QR code. Upload, scan, and download with no account required. Files stay available for up to one hour.',
        robots: 'index, follow',
        canonical: 'https://snapcopy.cc/',
      } satisfies PageSeo,
    },
    loadComponent: () => import('./upload/upload').then((module) => module.Upload),
  },
  {
    path: 'download/:uuid',
    pathMatch: 'full',
    title: 'Download Files | SnapCopy',
    data: {
      seo: {
        description: 'Download files shared with SnapCopy. Files stay available for up to one hour.',
        robots: 'noindex, nofollow',
      } satisfies PageSeo,
    },
    loadComponent: () => import('./download/download').then((module) => module.Download),
  },
];
