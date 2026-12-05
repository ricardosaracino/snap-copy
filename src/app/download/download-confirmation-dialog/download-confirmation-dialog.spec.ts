import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfirmationService } from '@openng/optimus-ui/api';
import { appConfig } from '../../app.config';
import { DownloadConfirmationDialog } from './download-confirmation-dialog';

describe('DownloadConfirmationDialog', () => {
  let fixture: ComponentFixture<DownloadConfirmationDialog>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DownloadConfirmationDialog],
      providers: [...appConfig.providers, ConfirmationService],
    }).compileComponents();
    fixture = TestBed.createComponent(DownloadConfirmationDialog);
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  it.each(['Download again', 'Cancel'])(
    'uses its ancestor confirmation service and reports hiding after %s',
    async (action) => {
      const accept = vi.fn();
      const hidden = vi.fn();
      fixture.componentInstance.hidden.subscribe(hidden);
      TestBed.inject(ConfirmationService).confirm({
        header: 'Download all files again?',
        message: 'Download the files again.',
        acceptLabel: 'Download again',
        rejectLabel: 'Cancel',
        rejectButtonProps: { autofocus: true },
        accept,
      });
      await fixture.whenStable();

      const dialog = document.querySelector<HTMLElement>(
        '[role="alertdialog"][aria-modal="true"]',
      )!;
      const buttons = Array.from(dialog.querySelectorAll('button'));
      const cancel = buttons.find((button) => button.textContent?.trim() === 'Cancel')!;
      await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
      buttons.find((button) => button.textContent?.trim() === action)!.click();
      await fixture.whenStable();

      expect(accept).toHaveBeenCalledTimes(action === 'Download again' ? 1 : 0);
      expect(hidden).toHaveBeenCalledOnce();
      expect(document.querySelector('[role="alertdialog"][aria-modal="true"]')).toBeNull();
    },
  );
});
