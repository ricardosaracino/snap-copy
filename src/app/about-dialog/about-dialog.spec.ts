import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../app.config';
import { AboutDialog } from './about-dialog';

describe('AboutDialog', () => {
  let fixture: ComponentFixture<AboutDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AboutDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(AboutDialog);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('opens a labeled About modal with the grouped technology stack', async () => {
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;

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
  });
});
