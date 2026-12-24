import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntervalTimerConfigService } from './services/interval-timer-config.service';
import { IntervalTimerConfig } from './types/interval-timer-config.interface';
import { ExportFile } from './utils/library-transfer';
import { WorkoutTransferComponent } from './workout-transfer.component';

class FakeConfigService {
  busy = signal(false);
  openFolderConfigs = signal<Partial<IntervalTimerConfig>[]>([{ id: 'a', name: 'A' }]);
  exportOpenFolder = vi.fn<() => ExportFile | undefined>(() => ({ name: 'legs.json', content: '{"a":1}' }));
  importFile = vi.fn().mockResolvedValue(true);
}

describe('WorkoutTransferComponent', () => {
  let fixture: ComponentFixture<WorkoutTransferComponent>;
  let service: FakeConfigService;
  const { createObjectURL, revokeObjectURL } = URL;
  let downloads: { name: string; href: string }[];
  let blobs: Blob[];

  beforeEach(() => {
    downloads = [];
    blobs = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ name: this.download, href: this.href });
    });

    service = new FakeConfigService();
    TestBed.configureTestingModule({
      imports: [WorkoutTransferComponent],
      providers: [{ provide: IntervalTimerConfigService, useValue: service }],
    });
    fixture = TestBed.createComponent(WorkoutTransferComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });

  const query = <T extends HTMLElement>(selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;

  it('downloads the open folder', () => {
    query('#export-folder').click();

    expect(downloads).toEqual([{ name: 'legs.json', href: 'blob:test' }]);
    expect(blobs[0].type).toBe('application/json');
    expect(blobs[0].size).toBe(7);
  });

  it('downloads nothing when the export is refused', () => {
    service.exportOpenFolder.mockReturnValue(undefined);
    query('#export-folder').click();
    expect(downloads).toEqual([]);
  });

  it('disables the export of an empty folder', () => {
    expect(query<HTMLButtonElement>('#export-folder').disabled).toBe(false);
    service.openFolderConfigs.set([]);
    fixture.detectChanges();
    expect(query<HTMLButtonElement>('#export-folder').disabled).toBe(true);
  });

  it('disables the import while connecting or syncing', () => {
    expect(query<HTMLButtonElement>('#import-workouts').disabled).toBe(false);
    service.busy.set(true);
    fixture.detectChanges();
    expect(query<HTMLButtonElement>('#import-workouts').disabled).toBe(true);
  });

  it('opens a picker for JSON files', () => {
    const input = query<HTMLInputElement>('#import-file');
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);

    query('#import-workouts').click();

    expect(click).toHaveBeenCalledTimes(1);
    expect(input.type).toBe('file');
    expect(input.accept).toBe('.json,application/json');
    expect(input.hidden).toBe(true);
  });

  it('imports the chosen file and resets the picker, so the same file can be chosen again', () => {
    const input = query<HTMLInputElement>('#import-file');
    const file = new File(['{}'], 'legs.json');
    Object.defineProperty(input, 'files', { value: [file] });
    Object.defineProperty(input, 'value', { value: 'C:\\fakepath\\legs.json', writable: true });

    input.dispatchEvent(new Event('change'));

    expect(service.importFile).toHaveBeenCalledExactlyOnceWith(file);
    expect(input.value).toBe('');
  });

  it('does nothing when no file is chosen', () => {
    query('#import-file').dispatchEvent(new Event('change'));
    expect(service.importFile).not.toHaveBeenCalled();
  });
});
