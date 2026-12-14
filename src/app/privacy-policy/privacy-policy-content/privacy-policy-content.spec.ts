import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PrivacyPolicyContent } from './privacy-policy-content';

describe('PrivacyPolicyContent', () => {
  let fixture: ComponentFixture<PrivacyPolicyContent>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [PrivacyPolicyContent] }).compileComponents();
    fixture = TestBed.createComponent(PrivacyPolicyContent);
    fixture.componentRef.setInput('idPrefix', 'policy');
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  it('labels each section with its own heading using the supplied prefix', () => {
    const sections = Array.from(element.querySelectorAll('section'));

    expect(sections).toHaveLength(6);
    for (const section of sections) {
      const heading = section.querySelector('h2')!;
      expect(heading.id).toMatch(/^policy-/);
      expect(section.getAttribute('aria-labelledby')).toBe(heading.id);
    }
    expect(new Set(sections.map((section) => section.getAttribute('aria-labelledby'))).size).toBe(
      6,
    );
  });
});
