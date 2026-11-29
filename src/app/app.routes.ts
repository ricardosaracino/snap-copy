import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./upload/upload').then((module) => module.Upload),
  },
  {
    path: 'download/:uuid',
    pathMatch: 'full',
    loadComponent: () => import('./download/download').then((module) => module.Download),
  },
];
