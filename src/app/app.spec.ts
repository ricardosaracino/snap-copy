import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterOutlet } from '@angular/router';
import { MessageService } from '@openng/optimus-ui/api';
import { App } from './app';
import { appConfig } from './app.config';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let element: HTMLElement;
  let http: HttpTestingController;
  let messages: MessageService;

  beforeEach(async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);

    // jsdom does not implement the viewport API used by the Optimus Menubar.
    vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    }));

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    http = TestBed.inject(HttpTestingController);
    messages = fixture.debugElement.injector.get(MessageService);
    vi.spyOn(messages, 'add');
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    try {
      TestBed.inject(HttpTestingController).verify();
    } finally {
      fixture.destroy();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  function optionsButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('nav button[aria-label="More options"]')!;
  }

  function optionsMenu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="menu"][aria-label="More options"]');
  }

  function dialogWithTitle(title: string): HTMLElement | null {
    return (
      Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).find(
        (dialog) =>
          document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent?.trim() ===
          title,
      ) ?? null
    );
  }

  function aboutDialog(): HTMLElement | null {
    return dialogWithTitle('About Snap Copy');
  }

  function privacyDialog(): HTMLElement | null {
    return dialogWithTitle('Privacy Statement');
  }

  function supportDialog(): HTMLElement | null {
    return dialogWithTitle('Support');
  }

  function footerSupportButton(): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>(
      'footer button[aria-label="Email Snap Copy support"]',
    )!;
  }

  function supportInput(
    field: 'from' | 'subject' | 'body',
  ): HTMLInputElement | HTMLTextAreaElement {
    return supportDialog()!.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `#support-${field}`,
    )!;
  }

  function dialogButton(dialog: HTMLElement, label: string): HTMLButtonElement {
    return Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === label,
    )!;
  }

  function closeButton(): HTMLButtonElement {
    return dialogButton(aboutDialog()!, 'Close');
  }

  async function openMenu(): Promise<HTMLElement> {
    optionsButton().focus();
    optionsButton().click();
    await fixture.whenStable();
    expect(optionsMenu()).not.toBeNull();
    return optionsMenu()!;
  }

  async function openAbout(): Promise<HTMLElement> {
    const menu = await openMenu();
    menu.querySelector<HTMLAnchorElement>('a')!.click();
    await fixture.whenStable();
    expect(aboutDialog()).not.toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton()));
    return aboutDialog()!;
  }

  async function openPrivacy(): Promise<HTMLElement> {
    const menu = await openMenu();
    menu.querySelector<HTMLAnchorElement>('[aria-label="Privacy Statement"] a')!.click();
    await fixture.whenStable();
    expect(privacyDialog()).not.toBeNull();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(dialogButton(privacyDialog()!, 'Close')),
    );
    return privacyDialog()!;
  }

  async function openSupport(source: 'header' | 'footer' = 'footer'): Promise<HTMLElement> {
    if (source === 'header') {
      const menu = await openMenu();
      menu.querySelector<HTMLAnchorElement>('[aria-label="Support"] a')!.click();
    } else {
      footerSupportButton().focus();
      footerSupportButton().click();
    }
    await fixture.whenStable();
    expect(supportDialog()).not.toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(supportInput('from')));
    return supportDialog()!;
  }

  async function fillSupport(
    subject: string,
    body: string,
    from = 'user@example.com',
  ): Promise<void> {
    for (const [field, value] of [
      ['from', from],
      ['subject', subject],
      ['body', body],
    ] as const) {
      const input = supportInput(field);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await fixture.whenStable();
  }

  it('renders labeled navigation with the welcome title and Home logo link', () => {
    const navigation = element.querySelector('nav');
    const homeLink = navigation?.querySelector<HTMLAnchorElement>('a[href="/"]');

    expect(navigation?.getAttribute('aria-label')).toBe('Main navigation');
    expect(navigation?.textContent).toContain('Welcome to Snap Copy');
    expect(homeLink?.getAttribute('aria-label')).toBe('Home');
    expect(homeLink?.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('renders the route outlet inside the main content', () => {
    expect(element.querySelector('main router-outlet')).not.toBeNull();
  });

  it('preserves the labeled social links in the footer', () => {
    const links = Array.from(
      element.querySelectorAll<HTMLAnchorElement>('footer a[href^="https://"]'),
    );

    expect(links.map((link) => link.href)).toEqual([
      'https://github.com/ricardosaracino',
      'https://www.linkedin.com/in/ricardo-saracino/',
      'https://www.facebook.com/profile.php?id=100025263383397',
      'https://x.com/ricardosaracino',
    ]);
    for (const link of links) {
      expect(link.getAttribute('aria-label')).toContain('opens in a new tab');
      expect(link.target).toBe('_blank');
      expect(link.relList.contains('noopener')).toBe(true);
      expect(link.relList.contains('noreferrer')).toBe(true);
    }
  });

  it('starts with a labeled three-dot menu button and closed overlays', () => {
    const button = optionsButton();

    expect(button).not.toBeNull();
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.querySelector('.pi-ellipsis-v')?.getAttribute('aria-hidden')).toBe('true');
    expect(optionsMenu()).toBeNull();
    expect(aboutDialog()).toBeNull();
    expect(privacyDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
  });

  it('opens the controlled menu with About, Privacy Statement, and Support actions', async () => {
    const menu = await openMenu();

    expect(optionsButton().getAttribute('aria-expanded')).toBe('true');
    expect(optionsButton().getAttribute('aria-controls')).toBe(menu.id);
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]'), (item) =>
        item.getAttribute('aria-label'),
      ),
    ).toEqual(['About', 'Privacy Statement', 'Support']);
    expect(document.activeElement).toBe(menu);
    expect(aboutDialog()).toBeNull();
    expect(privacyDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
  });

  it('opens a labeled Privacy Statement modal from the menu', async () => {
    const dialog = await openPrivacy();

    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Privacy Statement',
    );
    expect(dialog.querySelector('app-privacy-statement')).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
    expect(aboutDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'Space'] as const)(
    'opens Privacy Statement using arrow navigation and %s',
    async (code) => {
      const menu = await openMenu();
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }));
      await fixture.whenStable();
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true }),
      );
      await fixture.whenStable();

      const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
      expect(activeItem?.getAttribute('aria-label')).toBe('Privacy Statement');
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
      );
      await fixture.whenStable();

      expect(privacyDialog()).not.toBeNull();
      expect(optionsMenu()).toBeNull();
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(dialogButton(privacyDialog()!, 'Close')),
      );
    },
  );

  it.each(['Close', 'header close', 'Escape', 'backdrop'] as const)(
    'dismisses Privacy Statement with %s, restores focus, and supports reopening',
    async (action) => {
      const dialog = await openPrivacy();

      if (action === 'Close') {
        dialogButton(dialog, 'Close').click();
      } else if (action === 'header close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close Privacy Statement"]')!.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
      await fixture.whenStable();

      expect(privacyDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      await openPrivacy();
    },
  );

  it.each(['header', 'footer'] as const)('opens the support form from the %s', async (source) => {
    const dialog = await openSupport(source);

    expect(dialog.textContent).toContain('To: support@snapcopy.cc');
    expect(dialog.textContent).toContain('We\'ll reply to your email address.');
    expect(supportInput('from').value).toBe('');
    expect(supportInput('from').getAttribute('type')).toBe('email');
    expect(supportInput('from').getAttribute('autocomplete')).toBe('email');
    expect(supportInput('subject').value).toBe('');
    expect(supportInput('body').value).toBe('');
    expect(dialog.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(optionsMenu()).toBeNull();
    expect(aboutDialog()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();

    expect(supportDialog()).toBeNull();
    expect(document.activeElement).toBe(
      source === 'header' ? optionsButton() : footerSupportButton(),
    );
  });

  it.each([
    ['', ''],
    ['', 'A support message'],
    ['A support subject', ''],
    ['   ', 'A support message'],
    ['A support subject', ' \n\t '],
  ])('rejects an incomplete support form (%j, %j)', async (subject, body) => {
    const dialog = await openSupport();
    await fillSupport(subject, body);

    dialogButton(dialog, 'Send email').click();
    await fixture.whenStable();

    expect(window.open).not.toHaveBeenCalled();
    http.expectNone('/api/mail');
    expect(supportDialog()).toBe(dialog);
    expect(document.activeElement).toBe(supportInput(subject.trim() ? 'body' : 'subject'));
    if (!subject.trim()) {
      expect(dialog.querySelector('#support-subject-error')?.textContent?.trim()).toBe(
        'Enter a subject.',
      );
      expect(supportInput('subject').getAttribute('aria-invalid')).toBe('true');
    }
    if (!body.trim()) {
      expect(dialog.querySelector('#support-body-error')?.textContent?.trim()).toBe(
        'Enter a message.',
      );
      expect(supportInput('body').getAttribute('aria-invalid')).toBe('true');
    }
  });

  it.each(['', '   ', 'not-an-email', 'user@', 'one@example.com,two@example.com'])(
    'rejects an invalid reply address %j and focuses the email field',
    async (from) => {
      const dialog = await openSupport();
      await fillSupport('A support subject', 'A support message', from);
      dialogButton(dialog, 'Send email').click();
      await fixture.whenStable();

      http.expectNone('/api/mail');
      expect(supportDialog()).toBe(dialog);
      expect(document.activeElement).toBe(supportInput('from'));
      expect(dialog.querySelector('#support-from-error')?.textContent?.trim()).toBe(
        'Enter a valid email address.',
      );
      expect(supportInput('from').getAttribute('aria-invalid')).toBe('true');
      expect(supportInput('from').getAttribute('aria-describedby')).toBe('support-from-error');
    },
  );

  it.each(['header', 'footer'] as const)(
    'sends from the %s, closes with a toast, restores focus, and resets the form',
    async (source) => {
      const dialog = await openSupport(source);
      const subject = '  Upload & download + café? #1  ';
      const body = '  Hello <support> & thanks + 50%.\n\tSecond line: café ☕? #fragment  ';
      await fillSupport(subject, body, '  user+support@example.com  ');

      dialogButton(dialog, 'Send email').click();
      const request = http.expectOne('/api/mail');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        from: 'user+support@example.com',
        subject: subject.trim(),
        body,
      });
      expect(messages.add).not.toHaveBeenCalled();
      request.flush({ sent: true });
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(
        source === 'header' ? optionsButton() : footerSupportButton(),
      );
      expect(messages.add).toHaveBeenCalledExactlyOnceWith({
        severity: 'success',
        summary: 'Message sent',
        detail: 'Your support request has been submitted.',
      });
      expect(
        element.querySelector('.p-toast-message-success[role="alert"]')?.textContent,
      ).toContain('Your support request has been submitted.');
      expect(window.open).not.toHaveBeenCalled();

      const reopened = await openSupport();
      expect(supportInput('from').value).toBe('');
      expect(supportInput('subject').value).toBe('');
      expect(supportInput('body').value).toBe('');
      expect(reopened.querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(reopened.querySelector('form')!.classList.contains('ng-submitted')).toBe(false);
      expect(reopened.querySelector('form')!.classList.contains('ng-pristine')).toBe(true);
      expect(dialogButton(reopened, 'Send email').disabled).toBe(false);
    },
  );

  it('disables editing and dismissal while sending and prevents duplicate submissions', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    const send = dialogButton(dialog, 'Send email');
    send.click();
    const request = http.expectOne('/api/mail');
    fixture.detectChanges();

    expect(send.disabled).toBe(true);
    expect(send.classList.contains('p-button-loading')).toBe(true);
    expect(dialogButton(dialog, 'Close').disabled).toBe(true);
    expect(dialog.querySelector('[aria-label="Close Support"]')).toBeNull();
    expect(dialog.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
    for (const field of ['from', 'subject', 'body'] as const) {
      expect(supportInput(field).disabled).toBe(true);
    }

    send.click();
    dialog
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    dialogButton(dialog, 'Close').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();

    expect(supportDialog()).toBe(dialog);
    http.expectNone('/api/mail');
    request.flush({ sent: true });
    await fixture.whenStable();
    expect(messages.add).toHaveBeenCalledOnce();
  });

  it.each([0, 400, 502])(
    'retains form values after %i and allows retrying them unchanged',
    async (status) => {
      const dialog = await openSupport();
      await fillSupport('A support subject', 'A support message');
      dialogButton(dialog, 'Send email').click();
      const request = http.expectOne('/api/mail');
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush({ message: 'Private server detail' }, { status, statusText: 'Failure' });
      }
      await fixture.whenStable();

      http.expectNone('/api/mail');
      expect(supportDialog()).toBe(dialog);
      expect(supportInput('from').value).toBe('user@example.com');
      expect(supportInput('subject').value).toBe('A support subject');
      expect(supportInput('body').value).toBe('A support message');
      expect(dialog.querySelector('#support-send-error')?.textContent?.trim()).toBe(
        status === 400
          ? 'Check your email address, subject, and message, then try again.'
          : 'Could not send your message. Please try again.',
      );
      expect(dialog.querySelector('#support-send-error')?.getAttribute('role')).toBe('alert');
      expect(dialogButton(dialog, 'Send email').disabled).toBe(false);
      expect(dialogButton(dialog, 'Close').disabled).toBe(false);
      for (const field of ['from', 'subject', 'body'] as const) {
        expect(supportInput(field).disabled).toBe(false);
      }
      expect(messages.add).not.toHaveBeenCalled();

      dialogButton(dialog, 'Send email').click();
      fixture.detectChanges();
      expect(dialog.querySelector('#support-send-error')).toBeNull();
      const retry = http.expectOne('/api/mail');
      expect(retry.request.body).toEqual(request.request.body);
      retry.flush({ sent: true });
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
      expect(messages.add).toHaveBeenCalledOnce();
    },
  );

  it('clears send errors when dismissed and reopened', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    dialogButton(dialog, 'Send email').click();
    http.expectOne('/api/mail').error(new ProgressEvent('error'));
    await fixture.whenStable();

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();
    const reopened = await openSupport();
    expect(reopened.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(supportInput('from').value).toBe('');
    expect(supportInput('subject').value).toBe('');
    expect(supportInput('body').value).toBe('');
  });

  it('cancels an active send when destroyed without reporting success', async () => {
    const dialog = await openSupport();
    await fillSupport('A support subject', 'A support message');
    dialogButton(dialog, 'Send email').click();
    const request = http.expectOne('/api/mail');
    fixture.destroy();
    await fixture.whenStable();

    expect(request.cancelled).toBe(true);
    expect(messages.add).not.toHaveBeenCalled();
    expect(supportDialog()).toBeNull();
  });

  it.each(['Close', 'header close', 'Escape', 'backdrop'] as const)(
    'clears the support form and validation when dismissed with %s',
    async (action) => {
      const dialog = await openSupport();
      await fillSupport('', 'A message that should be cleared');
      dialogButton(dialog, 'Send email').click();
      await fixture.whenStable();
      expect(dialog.querySelector('#support-subject-error')).not.toBeNull();

      if (action === 'Close') {
        dialogButton(dialog, 'Close').click();
      } else if (action === 'header close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close Support"]')!.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
      await fixture.whenStable();

      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(footerSupportButton());
      const reopened = await openSupport('header');
      expect(supportInput('from').value).toBe('');
      expect(supportInput('subject').value).toBe('');
      expect(supportInput('body').value).toBe('');
      expect(reopened.querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(reopened.querySelector('form')!.classList.contains('ng-submitted')).toBe(false);
      expect(reopened.querySelector('form')!.classList.contains('ng-pristine')).toBe(true);
      expect(supportInput('subject').getAttribute('aria-invalid')).toBe('false');
      expect(supportInput('body').getAttribute('aria-invalid')).toBe('false');
    },
  );

  it.each(['Enter', 'Space'] as const)('opens Support using the keyboard and %s', async (code) => {
    const menu = await openMenu();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }));
    await fixture.whenStable();

    const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
    expect(activeItem?.getAttribute('aria-label')).toBe('Support');
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
    );
    await fixture.whenStable();

    expect(supportDialog()).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(supportInput('from')));
  });

  it.each(['Escape', 'outside click', 'toggle'] as const)(
    'dismisses the menu with %s and updates the expanded state',
    async (action) => {
      const menu = await openMenu();

      if (action === 'Escape') {
        menu.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
        );
      } else if (action === 'outside click') {
        document.body.click();
      } else {
        optionsButton().click();
      }
      await fixture.whenStable();

      expect(optionsMenu()).toBeNull();
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      expect(aboutDialog()).toBeNull();
      if (action === 'Escape') {
        expect(document.activeElement).toBe(optionsButton());
      }
    },
  );

  it('opens a labeled About modal with the grouped technology stack', async () => {
    const dialog = await openAbout();

    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'About Snap Copy',
    );
    expect(dialog.textContent).toContain('Share files between devices using a link or QR code.');
    expect(
      Array.from(dialog.querySelectorAll('h2'), (heading) => heading.textContent?.trim()),
    ).toEqual([
      'Frontend',
      'Interface',
      'Supporting libraries',
      'Backend',
      'Infrastructure',
      'Development and testing',
    ]);
    for (const technology of [
      'Angular',
      'Tailwind CSS',
      'Optimus UI',
      'angularx-qrcode',
      'NestJS',
      'Cloudflare',
      'DigitalOcean',
      'Mailtrap',
      'Vitest',
    ]) {
      expect(dialog.textContent).toContain(technology);
    }
    expect(optionsMenu()).toBeNull();
    expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
  });

  it.each(['Enter', 'Space'] as const)('opens About with arrow navigation and %s', async (code) => {
    const menu = await openMenu();
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }),
    );
    await fixture.whenStable();

    const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
    expect(activeItem?.getAttribute('aria-label')).toBe('About');
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, bubbles: true }),
    );
    await fixture.whenStable();

    expect(aboutDialog()).not.toBeNull();
    expect(optionsMenu()).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton()));
  });

  it.each(['Close', 'header close', 'Escape', 'backdrop'] as const)(
    'dismisses About with %s, restores focus, and supports reopening',
    async (action) => {
      const dialog = await openAbout();

      if (action === 'Close') {
        closeButton().click();
      } else if (action === 'header close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close About"]')!.click();
      } else if (action === 'Escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        dialog.parentElement!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
      await fixture.whenStable();

      expect(aboutDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());
      expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
      await openAbout();
    },
  );

  it.each(['/', '/download/shared-group'])(
    'opens and closes About, Privacy Statement, and Support without leaving %s',
    async (route) => {
      const router = TestBed.inject(Router);
      await router.navigateByUrl(route);
      if (route.startsWith('/download/')) {
        TestBed.inject(HttpTestingController)
          .expectOne('/api/download/shared-group')
          .flush({ files: [] });
      }
      await fixture.whenStable();

      const outlet = fixture.debugElement.query(By.directive(RouterOutlet))
        .componentInstance as RouterOutlet;
      const transferComponent = outlet.component;

      await openAbout();
      closeButton().click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(aboutDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const privacy = await openPrivacy();
      expect(router.url).toBe(route);
      expect(outlet.component).toBe(transferComponent);
      dialogButton(privacy, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(outlet.component).toBe(transferComponent);
      expect(privacyDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const support = await openSupport();
      dialogButton(support, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(supportDialog()).toBeNull();
      expect(document.activeElement).toBe(footerSupportButton());
    },
  );
});
