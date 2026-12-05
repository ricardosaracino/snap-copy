import { ComponentFixture, TestBed } from '@angular/core/testing';
import { appConfig } from '../../app.config';
import { DownloadSummaryDialog } from './download-summary-dialog';

describe('DownloadSummaryDialog', () => {
  let fixture: ComponentFixture<DownloadSummaryDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DownloadSummaryDialog],
      providers: appConfig.providers,
    }).compileComponents();
    fixture = TestBed.createComponent(DownloadSummaryDialog);
    fixture.componentRef.setInput('savedCount', 0);
    fixture.componentRef.setInput('failedCount', 2);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it('reports dismissal and shows updated totals when reopened', async () => {
    const hidden = vi.fn();
    fixture.componentInstance.hidden.subscribe(hidden);
    fixture.componentInstance.visible.set(true);
    await fixture.whenStable();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    expect(dialog.textContent).toContain('0 saved · 2 failed');
    const done = Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Done',
    )!;
    done.click();
    await fixture.whenStable();

    expect(fixture.componentInstance.visible()).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hidden).toHaveBeenCalledOnce();

    fixture.componentRef.setInput('savedCount', 2);
    fixture.componentRef.setInput('failedCount', 0);
    fixture.componentInstance.visible.set(true);
    await fixture.whenStable();

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('2 saved · 0 failed');
    expect(hidden).toHaveBeenCalledOnce();
  });
});
