import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../app.config';
import { PrivacyStatement } from './privacy-statement';

describe('PrivacyStatement', () => {
  let fixture: ComponentFixture<PrivacyStatement>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PrivacyStatement],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(PrivacyStatement);
    fixture.componentRef.setInput('year', 2031);
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    element = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
  });

  afterEach(() => fixture.destroy());

  it('provides dated, labeled sections and copyright for the privacy statement', () => {
    expect(element.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-04');
    expect(element.querySelector('small')?.textContent?.trim()).toBe('© 2031 Ricardo Saracino');
    expect(
      Array.from(element.querySelectorAll('section'), (section) =>
        section.querySelector(`#${section.getAttribute('aria-labelledby')}`)?.textContent?.trim(),
      ),
    ).toEqual([
      'Files and sharing',
      'Storage and deletion',
      'Security',
      'Support messages',
      'Infrastructure and browser data',
      'Contact and updates',
    ]);
  });

  it('provides a working email link for privacy questions', () => {
    const contact = element.querySelector<HTMLAnchorElement>('a');

    expect(contact?.getAttribute('href')).toBe('mailto:support@snapcopy.cc');
    expect(contact?.textContent?.trim()).toBe('support@snapcopy.cc');
  });
});
