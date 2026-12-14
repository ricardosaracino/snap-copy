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
    return dialogWithTitle('Privacy Policy');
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
    menu.querySelector<HTMLAnchorElement>('[aria-label="Privacy Policy"] a')!.click();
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

  it('renders labeled download and social links in the footer', () => {
    const links = Array.from(
      element.querySelectorAll<HTMLAnchorElement>('footer a[href^="https://"]'),
    );

    expect(links.map((link) => link.href)).toEqual([
      'https://github.com/ricardosaracino/snapcopy-android/releases/latest/snapcopy.apk',
      'https://github.com/ricardosaracino/snapcopy-explorer/releases/latest/SnapCopyExplorer-x64.msix',
      'https://github.com/ricardosaracino',
      'https://www.linkedin.com/in/ricardo-saracino/',
      'https://www.facebook.com/profile.php?id=100025263383397',
      'https://x.com/ricardosaracino',
    ]);
    expect(links[0].getAttribute('aria-label')).toBe('Download for Android (opens in a new tab)');
    expect(links[1].getAttribute('aria-label')).toBe('Download for Windows (opens in a new tab)');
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

  it('opens the controlled menu with About, Privacy Policy, and Support actions', async () => {
    const menu = await openMenu();

    expect(optionsButton().getAttribute('aria-expanded')).toBe('true');
    expect(optionsButton().getAttribute('aria-controls')).toBe(menu.id);
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]'), (item) =>
        item.getAttribute('aria-label'),
      ),
    ).toEqual(['About', 'Privacy Policy', 'Support']);
    expect(document.activeElement).toBe(menu);
    expect(aboutDialog()).toBeNull();
    expect(privacyDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
  });

  it('opens a labeled Privacy Policy modal from the menu', async () => {
    const dialog = await openPrivacy();

    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Privacy Policy',
    );
    expect(dialog.querySelector('#privacy-files')?.textContent?.trim()).toBe('Files and sharing');
    expect(optionsMenu()).toBeNull();
    expect(optionsButton().getAttribute('aria-expanded')).toBe('false');
    expect(aboutDialog()).toBeNull();
    expect(supportDialog()).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'Space'] as const)(
    'opens Privacy Policy using arrow navigation and %s',
    async (code) => {
      const menu = await openMenu();
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true }));
      await fixture.whenStable();
      menu.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true }),
      );
      await fixture.whenStable();

      const activeItem = document.getElementById(menu.getAttribute('aria-activedescendant')!);
      expect(activeItem?.getAttribute('aria-label')).toBe('Privacy Policy');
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
    'dismisses Privacy Policy with %s, restores focus, and supports reopening',
    async (action) => {
      const dialog = await openPrivacy();

      if (action === 'Close') {
        dialogButton(dialog, 'Close').click();
      } else if (action === 'header close') {
        dialog.querySelector<HTMLButtonElement>('[aria-label="Close Privacy Policy"]')!.click();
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

  it('shares the policy content between the page and modal with unique section labels', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/privacy-policy');
    await fixture.whenStable();
    const pageContent = element.querySelector<HTMLElement>('main app-privacy-policy-content')!;
    const dialog = await openPrivacy();
    const dialogContent = dialog.querySelector<HTMLElement>('app-privacy-policy-content')!;

    expect(pageContent).not.toBeNull();
    expect(dialogContent).not.toBeNull();
    expect(dialogContent.textContent).toBe(pageContent.textContent);
    const headings = [
      ...pageContent.querySelectorAll('h2'),
      ...dialogContent.querySelectorAll('h2'),
    ];
    expect(headings).toHaveLength(12);
    expect(new Set(headings.map((heading) => heading.id)).size).toBe(headings.length);
    for (const heading of headings) {
      expect(heading.parentElement?.getAttribute('aria-labelledby')).toBe(heading.id);
      expect(document.getElementById(heading.id)).toBe(heading);
    }

    dialogButton(dialog, 'Close').click();
    await fixture.whenStable();

    expect(router.url).toBe('/privacy-policy');
    expect(privacyDialog()).toBeNull();
    expect(element.querySelector('main app-privacy-policy-content')).toBe(pageContent);
    expect(document.activeElement).toBe(optionsButton());
  });

  it.each(['/', '/download/shared-group', '/privacy-policy'])(
    'opens and closes About, Privacy Policy, and Support without leaving %s',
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
      const pageComponent = outlet.component;

      await openAbout();
      closeButton().click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(aboutDialog()).toBeNull();
      expect(document.activeElement).toBe(optionsButton());

      const privacy = await openPrivacy();
      expect(router.url).toBe(route);
      expect(outlet.component).toBe(pageComponent);
      dialogButton(privacy, 'Close').click();
      await fixture.whenStable();

      expect(router.url).toBe(route);
      expect(outlet.component).toBe(pageComponent);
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
