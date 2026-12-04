import { NgOptimizedImage } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormGroupDirective, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterOutlet } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { Button, ButtonDirective, ButtonIcon } from '@openng/optimus-ui/button';
import { Dialog } from '@openng/optimus-ui/dialog';
import { InputText } from '@openng/optimus-ui/inputtext';
import { Menu } from '@openng/optimus-ui/menu';
import { Menubar } from '@openng/optimus-ui/menubar';
import { Textarea } from '@openng/optimus-ui/textarea';
import { Toast } from '@openng/optimus-ui/toast';
import { Toolbar } from '@openng/optimus-ui/toolbar';
import { emailSignal } from './email/email-signal';
import { PrivacyStatement } from './privacy-statement/privacy-statement';

@Component({
  host: {
    class: 'flex h-dvh flex-col overflow-hidden',
  },
  imports: [
    Button,
    ButtonDirective,
    ButtonIcon,
    Dialog,
    InputText,
    Menu,
    Menubar,
    NgOptimizedImage,
    PrivacyStatement,
    ReactiveFormsModule,
    RouterOutlet,
    Textarea,
    Toast,
    Toolbar,
  ],
  providers: [MessageService],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {

  protected aboutVisible = signal(false);

  protected readonly privacyVisible = signal(false);

  protected readonly supportVisible = signal(false);

  protected readonly supportMail = emailSignal();

  protected readonly supportForm = inject(NonNullableFormBuilder).group({
    from: ['', [Validators.required, Validators.email]],
    subject: ['', [Validators.required, Validators.pattern(/\S/)]],
    body: ['', [Validators.required, Validators.pattern(/\S/)]],
  });

  protected supportOpener: HTMLButtonElement | undefined;

  private readonly messages = inject(MessageService);

  protected readonly showAbout = () => this.aboutVisible.set(true);

  protected readonly showPrivacy = () => this.privacyVisible.set(true);

  protected readonly showSupport = () => this.supportVisible.set(true);

  protected async onSupportSubmit(element: HTMLFormElement): Promise<void> {
    if (this.supportMail.sending()) {
      return;
    }

    this.supportForm.markAllAsTouched();

    if (this.supportForm.invalid) {
      element.querySelector<HTMLElement>('[name].ng-invalid')?.focus();
      return;
    }

    const { from, subject, body } = this.supportForm.getRawValue();

    this.supportForm.disable({ emitEvent: false });

    try {
      const sent = await this.supportMail.send({
        from: from.trim(),
        subject: subject.trim(),
        body,
      });

      if (sent) {
        this.supportVisible.set(false);
        this.messages.add({
          severity: 'success',
          summary: 'Message sent',
          detail: 'Your support request has been submitted.',
        });
      }
    } finally {
      this.supportForm.enable({ emitEvent: false });
    }
  }

  protected onSupportHide(form: FormGroupDirective): void {
    // Restore focus before resetting so blur cannot mark the cleared form as touched.
    this.supportOpener?.focus();
    this.supportOpener = undefined;
    form.resetForm();
    this.supportMail.reset();
  }

  protected onSupportVisibleChange(visible: boolean, dialog: Dialog): void {
    // Optimus keeps its Escape/backdrop listeners active throughout the open dialog.
    this.supportVisible.set(visible || this.supportMail.sending());
    dialog.visible = this.supportVisible();
  }
}
