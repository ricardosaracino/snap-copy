import { NgOptimizedImage } from '@angular/common';
import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Menu } from '@openng/optimus-ui/menu';
import { Menubar } from '@openng/optimus-ui/menubar';
import { Toast } from '@openng/optimus-ui/toast';
import { Toolbar } from '@openng/optimus-ui/toolbar';
import { AboutDialog } from './about-dialog/about-dialog';
import { PrivacyStatement } from './privacy-statement/privacy-statement';
import { SupportDialog } from './support-dialog/support-dialog';

@Component({
  host: {
    class: 'flex h-dvh flex-col overflow-hidden',
  },
  imports: [
    AboutDialog,
    ButtonDirective,
    ButtonIcon,
    Menu,
    Menubar,
    NgOptimizedImage,
    PrivacyStatement,
    RouterOutlet,
    SupportDialog,
    Toast,
    Toolbar,
  ],
  providers: [MessageService],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {

  protected readonly aboutVisible = signal(false);
  protected readonly privacyVisible = signal(false);
  protected readonly supportVisible = signal(false);

  protected supportOpener: HTMLButtonElement | undefined;

  protected readonly showAbout = () => this.aboutVisible.set(true);
  protected readonly showPrivacy = () => this.privacyVisible.set(true);
  protected readonly showSupport = () => this.supportVisible.set(true);

  protected onSupportHide(): void {
    this.supportOpener?.focus();
    this.supportOpener = undefined;
  }
}
