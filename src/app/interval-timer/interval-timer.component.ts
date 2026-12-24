import { NgClass, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AlertService } from '../components/alert/services/alert.service';
import { CloudSyncComponent } from './cloud-sync.component';
import { IntervalTimerConfigService } from './services/interval-timer-config.service';
import { DEFAULT_FOLDER_ID, PRESET_LIMITS } from './types/interval-timer-config.interface';
import { YouTubePlayerService } from './services/youtube-player.service';
import { playBeep } from './utils/beep';
import { downloadFile } from './utils/download';
import { newId } from './utils/library';
import { extractYouTubeStartSeconds, extractYouTubeVideoId } from './utils/youtube';
import { YouTubePlayerHandle } from './utils/youtube-player';
import { WorkoutTransferComponent } from './workout-transfer.component';

const DEFAULT_SETTINGS: Readonly<{
  rounds: number;
  work: number;
  rest: number;
  intro: number;
  playSound: boolean;
  exercisesText: string;
  videoUrl: string;
  description: string;
}> = {
  rounds: 10,
  work: 30,
  rest: 0,
  intro: 0,
  playSound: true,
  exercisesText: '',
  videoUrl: '',
  description: '',
};

@Component({
  selector: 'app-interval-timer',
  imports: [FormsModule, NgClass, NgTemplateOutlet, CloudSyncComponent, WorkoutTransferComponent],
  template: `
    @let active = isTimerActive();
    @let started = sessionActive();
    <div class="d-flex flex-column gap-4 mx-auto" [style.max-width.px]="started ? 1250 : 1000">
      <div class="d-flex flex-column flex-lg-row gap-4 align-items-center align-items-lg-start">
        <div id="timer-display" class="d-flex flex-column align-items-center w-100 flex-lg-fill">
          <h2 id="timer-title" class="fs-1 text-center">{{ title() }}</h2>
          <div
            id="countdown-circle"
            class="p-5 display-1 shadow-lg fw-bold rounded-circle d-flex justify-content-center align-items-center"
            [ngClass]="{
              'text-success bg-success-subtle': phase() === 'work',
              'text-secondary bg-secondary-subtle': phase() === 'rest' || phase() === 'intro',
              'bg-white': phaseRemaining() === 0,
            }"
            style="width: 200px; height: 200px;"
          >
            {{ phaseRemaining() }}
          </div>
          @if (started) {
            <div id="phase-label" class="pt-3 fs-3 text-center">
              @if (phase() === 'intro') {
                Get Ready
              } @else {
                Interval {{ currentRound() }} of {{ rounds() }} —
                {{ phase() === 'work' ? 'Work' : 'Rest' }}
              }
            </div>
            <div class="d-flex gap-2 align-items-center justify-content-center pt-3">
              <ng-container [ngTemplateOutlet]="sessionControls" />
            </div>
          }
        </div>
        @if (currentExercise() || (started && videoId())) {
          <div
            id="side-panel"
            class="d-flex flex-column align-items-center align-items-lg-end justify-content-start w-100 flex-lg-fill"
          >
            @if (currentExercise(); as exercise) {
              <div
                id="exercise-line"
                class="fw-normal text-secondary text-center text-lg-end px-4 py-3 bg-secondary-subtle border border-secondary-subtle rounded-3 shadow-sm"
                [ngClass]="started ? 'fs-1' : 'fs-2'"
              >
                {{ exercise }}
              </div>
            }
            @if (started && videoId(); as id) {
              <div id="video-panel" class="w-100" style="max-width: 600px; aspect-ratio: 16 / 9;">
                <div #videoPlayerContainer class="w-100 h-100"></div>
              </div>
            }
          </div>
        }
      </div>

      @if (!started) {
        <div class="d-flex flex-column flex-lg-row gap-4 justify-content-center align-items-start">
          <div class="d-flex flex-column flex-wrap gap-4 justify-content-center align-items-center">
            <div
              class="text-center gap-2 d-flex flex-column flex-wrap flex-md-row my-3 align-items-center container-fluid justify-content-start"
            >
              <div class="form-floating col-md-3 col-6 flex-shrink-1">
                <input
                  type="number"
                  class="form-control"
                  [ngModel]="rounds()"
                  (ngModelChange)="rounds.set($event)"
                  [max]="120"
                  [min]="1"
                  [step]="1"
                  placeholder="Rounds"
                  id="rounds"
                />
                <label for="rounds" class="form-label">Number of rounds</label>
              </div>
              <div class="form-floating col-md-3 col-6 flex-shrink-1">
                <input
                  type="number"
                  class="form-control"
                  [ngModel]="work()"
                  (ngModelChange)="work.set($event)"
                  [max]="120"
                  [min]="10"
                  [step]="5"
                  placeholder="Work"
                  id="work"
                />
                <label for="work" class="form-label">Work duration</label>
              </div>
              <div class="form-floating col-md-3 col-6 flex-shrink-1">
                <input
                  type="number"
                  class="form-control"
                  [ngModel]="rest()"
                  (ngModelChange)="rest.set($event)"
                  [max]="60"
                  [min]="0"
                  [step]="5"
                  placeholder="Rest"
                  id="rest"
                />
                <label for="rest" class="form-label">Rest duration</label>
              </div>
              <div class="form-floating col-md-3 col-6 flex-shrink-1">
                <input
                  type="number"
                  class="form-control"
                  [ngModel]="intro()"
                  (ngModelChange)="intro.set($event)"
                  [max]="300"
                  [min]="0"
                  [step]="5"
                  placeholder="Get Ready"
                  id="intro"
                />
                <label for="intro" class="form-label">Get Ready</label>
              </div>
              <ng-container [ngTemplateOutlet]="sessionControls" />
            </div>

            <div
              id="total-duration"
              class="text-body-secondary col-12 text-start p-2 fs-5 border-top"
            >
              Total duration: {{ totalDurationLabel() }}
            </div>

            <div
              id="folder-control"
              class="d-flex flex-wrap gap-2 align-items-center justify-content-start w-100 pt-3 border-top small text-body-secondary"
            >
              @switch (folderMode()) {
                @case ('read') {
                  <span id="folder-name" class="fw-semibold">📁 {{ openFolderName() }}</span>
                }
                @case ('select') {
                  <select
                    class="form-select form-select-sm w-auto"
                    id="folder-select"
                    aria-label="Folder"
                    (change)="onFolderChoice($any($event.target).value)"
                  >
                    @for (f of folders(); track f.id) {
                      <option [value]="f.id" [selected]="f.id === openFolderId()">{{ f.name }}</option>
                    }
                    <option value="__new">+ New folder…</option>
                    @if (openFolderId() !== defaultFolderId) {
                      <option value="__rename">Rename "{{ openFolderName() }}"…</option>
                      <option value="__delete">Delete "{{ openFolderName() }}"…</option>
                    }
                  </select>
                }
                @case ('delete') {
                  <span id="folder-delete-message">{{ folderDeleteMessage() }}</span>
                  <button class="btn btn-sm btn-outline-danger" id="folder-delete-confirm" (click)="confirmFolderDelete()">
                    Delete
                  </button>
                  <button class="btn btn-sm btn-outline-secondary" id="folder-cancel" (click)="folderMode.set('read')">
                    Cancel
                  </button>
                }
                @default {
                  <input
                    type="text"
                    class="form-control form-control-sm w-auto"
                    id="folder-name-input"
                    aria-label="Folder name"
                    placeholder="Folder name"
                    [attr.maxlength]="limits.folderName"
                    [value]="folderNameDraft()"
                    (input)="folderNameDraft.set($any($event.target).value)"
                    (keydown.enter)="confirmFolderName()"
                  />
                  <button class="btn btn-sm btn-outline-primary" id="folder-ok" (click)="confirmFolderName()">OK</button>
                  <button class="btn btn-sm btn-outline-secondary" id="folder-cancel" (click)="folderMode.set('read')">
                    Cancel
                  </button>
                }
              }
              @if (folderMode() === 'read' || folderMode() === 'select') {
                <button
                  class="btn btn-sm btn-link p-0 text-decoration-none"
                  id="folder-edit-toggle"
                  aria-label="Edit folders"
                  [attr.aria-pressed]="folderMode() === 'select'"
                  (click)="toggleFolderEdit()"
                >
                  ✎
                </button>
              }
              @if (openFolderCount() === 0) {
                <span id="folder-empty-hint" class="fst-italic">No workouts in this folder yet</span>
              }
            </div>

            <!-- Hidden while a folder is being chosen, named or deleted, so nothing is saved into the previous folder by mistake. -->
            @if (folderMode() === 'read') {
              <div
                class="d-flex flex-column flex-wrap flex-lg-row gap-2 align-items-center justify-content-start w-100 small text-body-secondary"
              >
                <select
                  class="form-select form-select-sm w-auto"
                  [ngModel]="selectedConfigId()"
                  (ngModelChange)="selectedConfigId.set($event)"
                  id="savedConfigs"
                  aria-label="Saved configurations"
                >
                  <option value="" disabled>Saved configs…</option>
                  @for (c of savedConfigs(); track c.id) {
                    <option [value]="c.id">{{ c.name }}</option>
                  }
                </select>
                <button
                  class="btn btn-sm btn-outline-secondary"
                  (click)="loadSelectedConfig()"
                  [disabled]="!selectedConfigId()"
                >
                  Load
                </button>
                <button
                  class="btn btn-sm btn-outline-secondary"
                  (click)="deleteSelectedConfig()"
                  [disabled]="!selectedConfigId()"
                >
                  Delete
                </button>
                <button
                  class="btn btn-sm btn-outline-secondary"
                  id="copy-config-link"
                  (click)="copyConfigLink()"
                  [disabled]="!selectedConfigId()"
                >
                  Copy Link
                </button>
                <button
                  class="btn btn-sm btn-outline-secondary"
                  id="export-config"
                  (click)="exportSelectedConfig()"
                  [disabled]="!selectedConfigId()"
                >
                  Export
                </button>
                <input
                  type="text"
                  class="form-control form-control-sm w-auto"
                  [ngModel]="newConfigName()"
                  (ngModelChange)="newConfigName.set($event)"
                  placeholder="Config name"
                  [maxlength]="limits.name"
                  id="newConfigName"
                  aria-label="Config name"
                />
                <button class="btn btn-sm btn-outline-secondary" id="save-config" (click)="saveCurrentConfig()">
                  Save
                </button>
                @if (loadedConfig()) {
                  <button class="btn btn-sm btn-outline-secondary" id="save-config-as-new" (click)="saveAsNewConfig()">
                    Save as new
                  </button>
                }
              </div>
              <app-workout-transfer class="w-100" />
            }
            <app-cloud-sync />
          </div>

          <div class="d-flex flex-column gap-2 w-100" style="max-width: 320px;">
            <label for="description" class="form-label fw-semibold"
              >Description <span class="text-body-secondary fw-normal">(optional)</span></label
            >
            <textarea
              class="form-control"
              id="description"
              rows="3"
              [maxlength]="limits.description"
              [ngModel]="description()"
              (ngModelChange)="description.set($event)"
              placeholder="Notes, e.g. equipment needed"
            ></textarea>

            <label for="exercises" class="form-label fw-semibold"
              >Exercises <span class="text-body-secondary fw-normal">(optional)</span></label
            >
            <textarea
              class="form-control"
              id="exercises"
              rows="8"
              [maxlength]="limits.exercises"
              [ngModel]="exercisesText()"
              (ngModelChange)="exercisesText.set($event)"
              placeholder="One exercise per line, e.g.&#10;Push-ups&#10;Squats&#10;Plank"
            ></textarea>

            <label for="videoUrl" class="form-label fw-semibold"
              >Video <span class="text-body-secondary fw-normal">(optional)</span></label
            >
            <input
              type="text"
              class="form-control"
              id="videoUrl"
              [maxlength]="limits.videoUrl"
              [ngModel]="videoUrl()"
              (ngModelChange)="videoUrl.set($event)"
              placeholder="YouTube video, Shorts, or share link"
            />
            @if (videoUrl() && !videoId()) {
              <div class="form-text text-danger">Enter a valid YouTube URL</div>
            }
          </div>
        </div>
      }

      <ng-template #sessionControls>
        <label
          class="d-flex gap-2 align-items-center px-2 text-nowrap"
          [ngClass]="{ 'col-md-3 col-6': !started }"
        >
          <input
            type="checkbox"
            class="form-check-input"
            name="playSound"
            [ngModel]="playSound()"
            (ngModelChange)="playSound.set($event)"
          />
          <span class="form-check-label">Sound</span>
        </label>
        <button
          class="btn"
          id="toggle-started"
          (click)="toggleTimerStarted()"
          [ngClass]="started ? 'btn-outline-primary' : 'btn-primary'"
        >
          {{ started ? 'Stop' : 'Start' }}
        </button>
        @if (started) {
          <button class="btn btn-primary" id="toggle-active" (click)="toggleTimerActive()">
            {{ active ? 'Pause' : 'Resume' }}
          </button>
        } @else {
          <button class="btn btn-outline-secondary" id="reset-settings" (click)="resetSettings()">
            Reset
          </button>
        }
      </ng-template>
    </div>
  `,
})
export class IntervalTimerComponent {
  rounds = model(DEFAULT_SETTINGS.rounds);
  work = model(DEFAULT_SETTINGS.work);
  rest = model(DEFAULT_SETTINGS.rest);
  intro = model(DEFAULT_SETTINGS.intro);
  playSound = model(DEFAULT_SETTINGS.playSound);
  exercisesText = model(DEFAULT_SETTINGS.exercisesText);
  videoUrl = model(DEFAULT_SETTINGS.videoUrl);
  description = model(DEFAULT_SETTINGS.description);

  protected readonly videoId = computed(() => extractYouTubeVideoId(this.videoUrl()));
  private readonly videoStartSeconds = computed(() => extractYouTubeStartSeconds(this.videoUrl()));
  private readonly videoPlayerContainer =
    viewChild<ElementRef<HTMLDivElement>>('videoPlayerContainer');
  private readonly youtubePlayerService = inject(YouTubePlayerService);
  private videoPlayer: YouTubePlayerHandle | null = null;

  phase = signal<'intro' | 'work' | 'rest'>('work');
  currentRound = signal(1);
  phaseRemaining = signal(0);
  sessionActive = signal(false);
  isTimerActive = signal(false);

  protected readonly totalDurationLabel = computed(() => {
    const totalSeconds =
      this.intro() + this.rounds() * this.work() + Math.max(0, this.rounds() - 1) * this.rest();
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  });

  private readonly exerciseLines = computed<string[]>(() => {
    const text = this.exercisesText();
    if (text.trim() === '') {
      return [];
    }
    return text.replace(/\n$/, '').split('\n');
  });

  protected readonly currentExercise = computed<string | null>(() => {
    const lines = this.exerciseLines();
    if (lines.length === 0) {
      return null;
    }

    if (!this.sessionActive()) {
      return `Next: ${this.exerciseLabelForRound(1, lines)}`;
    }

    const phase = this.phase();
    const round = phase === 'rest' ? this.currentRound() + 1 : this.currentRound();
    const label = this.exerciseLabelForRound(round, lines);

    return phase === 'work' ? label : `Next: ${label}`;
  });

  private exerciseLabelForRound(round: number, lines: string[]): string {
    const line = lines[(round - 1) % lines.length].trim();
    return line === '' ? 'Staple exercise' : line;
  }

  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private targetTime = 0;
  /** Exact time left in the phase when paused; null when not paused. */
  private pausedRemainingMs: number | null = null;

  protected readonly limits = PRESET_LIMITS;
  private readonly configService = inject(IntervalTimerConfigService);
  /** The open folder's workouts, by name. */
  protected readonly savedConfigs = this.configService.openFolderConfigs;
  protected selectedConfigId = signal('');
  protected newConfigName = signal('');

  protected readonly defaultFolderId = DEFAULT_FOLDER_ID;
  protected readonly folders = this.configService.folders;
  protected readonly openFolderId = this.configService.openFolderId;
  /** `read`: the open folder as text; `select`: the folder dropdown; the others replace it with an inline prompt. */
  protected readonly folderMode = signal<'read' | 'select' | 'new' | 'rename' | 'delete'>('read');
  protected readonly folderNameDraft = signal('');
  protected readonly openFolderName = computed(
    () => this.folders().find((f) => f.id === this.openFolderId())?.name ?? '',
  );
  protected readonly openFolderCount = computed(() => this.savedConfigs().length);
  protected readonly folderDeleteMessage = computed(() => {
    const n = this.openFolderCount();
    const workouts = n === 0 ? '' : ` and its ${n} workout${n === 1 ? '' : 's'}`;
    return `Delete folder ${this.openFolderName()}${workouts}?`;
  });

  protected toggleFolderEdit(): void {
    this.folderMode.update((mode) => (mode === 'read' ? 'select' : 'read'));
  }

  protected onFolderChoice(value: string): void {
    if (value === '__new') {
      this.folderNameDraft.set('');
      this.folderMode.set('new');
    } else if (value === '__rename') {
      this.folderNameDraft.set(this.openFolderName());
      this.folderMode.set('rename');
    } else if (value === '__delete') {
      this.folderMode.set('delete');
    } else {
      this.switchFolder(value);
      this.folderMode.set('read');
    }
  }

  /** OK in the inline name field; the field stays open when the name is refused. */
  protected confirmFolderName(): void {
    if (this.folderMode() === 'new') {
      const folder = this.configService.createFolder(this.folderNameDraft());
      if (!folder) {
        return;
      }
      this.switchFolder(folder.id);
    } else if (!this.configService.renameFolder(this.openFolderId(), this.folderNameDraft())) {
      return;
    }
    this.folderMode.set('read');
  }

  protected confirmFolderDelete(): void {
    const id = this.openFolderId();
    if (this.loadedConfig()?.folderId === id) {
      this.unload();
    }
    this.configService.removeFolder(id);
    this.selectedConfigId.set('');
    this.folderMode.set('read');
  }

  /**
   * Opens another folder. The loaded workout is unloaded (the form keeps its values), but its name stays the default
   * name for Save, so Load → switch folder → Save copies it under the same name.
   */
  protected switchFolder(id: string): void {
    const loaded = this.loadedConfig();
    if (loaded) {
      this.loadedId.set(null);
      this.rememberedName.set(loaded.name);
    }
    this.configService.openFolder(id);
    this.selectedConfigId.set('');
  }

  /** The workout Load was last clicked for; decides whether Save updates it or creates a new one. */
  protected readonly loadedId = signal<string | null>(null);
  /** Default name for Save after a folder switch unloaded a workout. */
  protected readonly rememberedName = signal('');
  /** The loaded workout, while it still exists. */
  protected readonly loadedConfig = computed(() => {
    const id = this.loadedId();
    return id === null ? undefined : this.configService.load(id);
  });

  /**
   * Keeps the selection and the loaded workout inside the open folder when the library changes without
   * `switchFolder` (a sync, connecting or disconnecting cloud storage, a folder deleted elsewhere).
   */
  private readonly dropStaleSelection = effect(() => {
    const folderId = this.openFolderId();
    const ids = new Set(this.savedConfigs().map((c) => c.id));
    untracked(() => {
      if (this.selectedConfigId() && !ids.has(this.selectedConfigId())) {
        this.selectedConfigId.set('');
      }
      const loadedId = this.loadedId();
      if (loadedId === null || ids.has(loadedId)) {
        return;
      }
      const loaded = this.loadedConfig();
      this.loadedId.set(null);
      // Like a folder switch: the workout still exists elsewhere, so Save copies it under its name.
      this.rememberedName.set(loaded && loaded.folderId !== folderId ? loaded.name : '');
    });
  });

  /** The running workout's name when it is a loaded saved workout, otherwise the page title. */
  protected readonly title = computed(() => {
    const loaded = this.loadedConfig();
    return this.sessionActive() && loaded ? loaded.name : 'Interval Timer';
  });

  private readonly route = inject(ActivatedRoute);

  constructor() {
    // ?config=<id>; links copied before workouts had ids carry the name, which works while it is unique.
    const param = this.route.snapshot.queryParamMap.get('config');
    const config = param ? (this.configService.load(param) ?? this.configService.findUniqueByName(param)) : undefined;
    if (config) {
      this.configService.openFolder(config.folderId);
      this.selectedConfigId.set(config.id);
      this.loadSelectedConfig();
    }
  }

  protected loadSelectedConfig(): void {
    const config = this.configService.load(this.selectedConfigId());
    if (!config) {
      return;
    }
    this.rounds.set(config.rounds);
    this.work.set(config.work);
    this.rest.set(config.rest);
    this.playSound.set(config.playSound);
    this.exercisesText.set(config.exercises ?? '');
    this.videoUrl.set(config.videoUrl ?? '');
    this.description.set(config.description ?? '');
    this.intro.set(config.intro ?? 0);
    this.loadedId.set(config.id);
    this.rememberedName.set('');
  }

  /** Updates the loaded workout (renaming it if a name is typed), or creates one in the open folder. */
  protected saveCurrentConfig(): void {
    const typedName = this.newConfigName().trim();
    const loaded = this.loadedConfig();
    if (loaded) {
      this.store(loaded.id, loaded.folderId, typedName || loaded.name);
    } else {
      this.store(newId(), this.openFolderId(), typedName || this.rememberedName() || this.generateDefaultName());
    }
  }

  /** Copies the loaded workout's settings into a new workout in the same folder. */
  protected saveAsNewConfig(): void {
    const loaded = this.loadedConfig();
    if (loaded) {
      this.store(newId(), loaded.folderId, this.newConfigName().trim() || loaded.name);
    }
  }

  private store(id: string, folderId: string, name: string): void {
    const saved = this.configService.save({
      id,
      folderId,
      name,
      rounds: this.rounds(),
      work: this.work(),
      rest: this.rest(),
      playSound: this.playSound(),
      exercises: this.exercisesText(),
      videoUrl: this.videoUrl(),
      description: this.description(),
      intro: this.intro(),
    });
    if (!saved) {
      return;
    }
    this.newConfigName.set('');
    this.loadedId.set(saved.id);
    this.selectedConfigId.set(saved.id);
    this.rememberedName.set('');
  }

  protected deleteSelectedConfig(): void {
    const id = this.selectedConfigId();
    if (!id) {
      return;
    }
    if (id === this.loadedId()) {
      this.unload();
    }
    this.configService.remove(id);
    this.selectedConfigId.set('');
  }

  private unload(): void {
    this.loadedId.set(null);
    this.rememberedName.set('');
  }

  private readonly alertService = inject(AlertService);

  protected async copyConfigLink(): Promise<void> {
    const url = `${location.origin}${location.pathname}?config=${encodeURIComponent(this.selectedConfigId())}`;
    await navigator.clipboard.writeText(url);
    this.alertService.showAlert({ type: 'success', text: 'Link copied!' });
  }

  protected exportSelectedConfig(): void {
    const file = this.configService.exportPreset(this.selectedConfigId());
    if (file) {
      downloadFile(file);
    }
  }

  private generateDefaultName(): string {
    const rest = this.rest() > 0 ? `/${this.rest()}` : '';
    const intro = this.intro() > 0 ? ` (${this.intro()}s get ready)` : '';
    const sound = this.playSound() ? '' : ' (silent)';
    return `${this.rounds()}x${this.work()}${rest}${intro}${sound}`;
  }

  protected resetSettings(): void {
    this.rounds.set(DEFAULT_SETTINGS.rounds);
    this.work.set(DEFAULT_SETTINGS.work);
    this.rest.set(DEFAULT_SETTINGS.rest);
    this.playSound.set(DEFAULT_SETTINGS.playSound);
    this.exercisesText.set(DEFAULT_SETTINGS.exercisesText);
    this.videoUrl.set(DEFAULT_SETTINGS.videoUrl);
    this.description.set(DEFAULT_SETTINGS.description);
    this.intro.set(DEFAULT_SETTINGS.intro);
    this.newConfigName.set('');
    this.selectedConfigId.set('');
    this.unload();
  }

  protected toggleTimerStarted() {
    if (this.sessionActive()) {
      // stop timer
      this.sessionActive.set(false);
      this.isTimerActive.set(false);
      this.phase.set('work');
      this.currentRound.set(1);
      this.phaseRemaining.set(0);
    } else {
      // start timer
      this.pausedRemainingMs = null; // discard a pause left over from a stopped session
      this.currentRound.set(1);
      if (this.intro() > 0) {
        this.phase.set('intro');
        this.phaseRemaining.set(this.intro());
      } else {
        this.phase.set('work');
        this.phaseRemaining.set(this.work());
      }
      this.sessionActive.set(true);
      this.isTimerActive.set(true);
    }
  }

  protected toggleTimerActive() {
    if (this.isTimerActive()) {
      // Keep the exact time left: phaseRemaining is rounded up to whole seconds, and
      // resuming from it would add up to a second per pause.
      this.pausedRemainingMs = Math.max(0, this.targetTime - Date.now());
    }
    this.isTimerActive.update((active) => !active);
  }

  private secondsUntilTarget(): number {
    return Math.max(0, Math.ceil((this.targetTime - Date.now()) / 1000));
  }

  private readonly tick = () => {
    // Calculate true remaining time based on a system clock
    const remaining = this.secondsUntilTarget();
    this.phaseRemaining.set(remaining);

    if (this.playSound() && remaining <= 3) {
      playBeep(remaining === 0 ? 0.5 : 0.2);
    }

    if (remaining <= 0) {
      this.advancePhase();
    }
  };

  private advancePhase() {
    if (this.phase() === 'intro') {
      this.startPhase('work', this.work());
      return;
    }

    if (this.phase() === 'work') {
      if (this.currentRound() >= this.rounds()) {
        this.completeSession();
        return;
      }
      if (this.rest() > 0) {
        this.startPhase('rest', this.rest());
        return;
      }
    }

    this.currentRound.update((round) => round + 1);
    this.startPhase('work', this.work());
  }

  private startPhase(phase: 'work' | 'rest', durationSeconds: number) {
    this.phase.set(phase);
    // Chain from the previous phase's scheduled end rather than Date.now(): the tick that
    // notices a phase end is always somewhat late, and that lateness must not carry over.
    this.targetTime += durationSeconds * 1000;
    const remaining = this.secondsUntilTarget();
    this.phaseRemaining.set(remaining);

    if (remaining <= 0) {
      // This phase also already elapsed (e.g. a throttled background tab skipped ticks).
      this.advancePhase();
    }
  }

  private completeSession() {
    this.isTimerActive.set(false);
    this.sessionActive.set(false);
    this.phaseRemaining.set(0);
    this.currentRound.set(1);
    this.phase.set('work');
  }

  private readonly manageInterval = effect((onCleanup) => {
    const active = this.isTimerActive();
    const running = this.sessionActive();

    if (!running || !active) {
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
    } else if (!this.timerInterval) {
      // untracked: reading phaseRemaining here must not make every tick re-run this
      // effect, which would re-anchor targetTime to the rounded remaining seconds.
      const remainingMs = this.pausedRemainingMs ?? untracked(this.phaseRemaining) * 1000;
      this.pausedRemainingMs = null;
      this.targetTime = Date.now() + remainingMs;
      this.timerInterval = setInterval(this.tick, 1_000);
    }

    onCleanup(() => {
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
    });
  });

  private readonly manageVideoPlayer = effect((onCleanup) => {
    const running = this.sessionActive();
    const id = this.videoId();
    const startSeconds = this.videoStartSeconds();
    const container = this.videoPlayerContainer();

    // create() is async: if this effect is cleaned up (e.g. the session stops) before the
    // player is ready, the late handle must be destroyed instead of adopted.
    let cancelled = false;

    if (running && id && container) {
      this.youtubePlayerService.create(container.nativeElement, id, startSeconds).then((handle) => {
        if (cancelled) {
          handle.destroy();
          return;
        }
        this.videoPlayer = handle;
        handle.play();
      });
    }

    onCleanup(() => {
      cancelled = true;
      if (this.videoPlayer) {
        this.videoPlayer.destroy();
        this.videoPlayer = null;
      }
    });
  });

  private readonly syncVideoPlaybackState = effect(() => {
    const active = this.isTimerActive();
    if (!this.videoPlayer) {
      return;
    }
    if (active) {
      this.videoPlayer.play();
    } else {
      this.videoPlayer.pause();
    }
  });
}
