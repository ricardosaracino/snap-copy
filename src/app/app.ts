import { NgOptimizedImage } from '@angular/common';
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Menubar } from '@openng/optimus-ui/menubar';
import { Toolbar } from '@openng/optimus-ui/toolbar';

@Component({
  host: {
    class: 'flex h-dvh flex-col overflow-hidden',
  },
  imports: [ButtonDirective, ButtonIcon, Menubar, NgOptimizedImage, RouterOutlet, Toolbar],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
}
