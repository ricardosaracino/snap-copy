import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { App } from './app';
import { appConfig } from './app.config';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let element: HTMLElement;

  beforeEach(async () => {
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
      providers: appConfig.providers,
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should render labeled navigation with SnapCopy and a Home link', () => {
    const navigation = element.querySelector('nav');
    const homeLink = navigation?.querySelector<HTMLAnchorElement>('a[href="/"]');

    expect(navigation?.getAttribute('aria-label')).toBe('Main navigation');
    expect(navigation?.textContent).toContain('SnapCopy');
    expect(homeLink?.textContent?.trim()).toBe('Home');
  });

  it('should display the welcome banner in the main content', () => {
    expect(element.querySelector('main h1')?.textContent).toBe('Welcome to SnapCopy');
  });

  it('should display the current year and SnapCopy in the footer', () => {
    expect(element.querySelector('footer')?.textContent).toContain(
      `© ${new Date().getFullYear()} SnapCopy`,
    );
  });

  it('should navigate Home to the root', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?from=test');
    await fixture.whenStable();

    const homeLink = element.querySelector<HTMLAnchorElement>('nav a[href="/"]');
    expect(homeLink).not.toBeNull();
    homeLink?.click();
    await fixture.whenStable();

    expect(router.url).toBe('/');
  });
});
