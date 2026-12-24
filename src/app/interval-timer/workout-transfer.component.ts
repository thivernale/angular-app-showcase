import { Component, computed, inject } from '@angular/core';
import { IntervalTimerConfigService } from './services/interval-timer-config.service';
import { downloadFile } from './utils/download';

/** Exports the open folder's workouts to a file and imports such files. */
@Component({
  selector: 'app-workout-transfer',
  template: `
    <div class="d-flex flex-wrap gap-2 align-items-center small">
      <button
        type="button"
        class="btn btn-sm btn-outline-secondary"
        id="export-folder"
        [disabled]="isEmpty()"
        (click)="exportFolder()"
      >
        Export folder
      </button>
      <button
        type="button"
        class="btn btn-sm btn-outline-secondary"
        id="import-workouts"
        [disabled]="configService.busy()"
        (click)="fileInput.click()"
      >
        Import…
      </button>
      <input
        #fileInput
        type="file"
        id="import-file"
        accept=".json,application/json"
        aria-label="File with workouts to import"
        hidden
        (change)="importFrom(fileInput)"
      />
    </div>
  `,
})
export class WorkoutTransferComponent {
  protected readonly configService = inject(IntervalTimerConfigService);
  protected readonly isEmpty = computed(() => this.configService.openFolderConfigs().length === 0);

  protected exportFolder(): void {
    const file = this.configService.exportOpenFolder();
    if (file) {
      downloadFile(file);
    }
  }

  protected importFrom(input: HTMLInputElement): void {
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    // Without this, choosing the same file again would not fire a change event.
    input.value = '';
    void this.configService.importFile(file);
  }
}
