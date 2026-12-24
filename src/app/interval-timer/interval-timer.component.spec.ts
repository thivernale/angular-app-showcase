import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, Params } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertService } from '../components/alert/services/alert.service';
import { IntervalTimerComponent } from './interval-timer.component';
import { IntervalTimerConfigService } from './services/interval-timer-config.service';
import { YouTubePlayerService } from './services/youtube-player.service';

class FakeOscillator {
  frequency = { setValueAtTime: vi.fn() };
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn((atTime: number) => beepStopTimes.push(atTime));
}

class FakeAudioContext {
  currentTime = 0;
  destination = {};
  createOscillator = () => new FakeOscillator();
}

let beepStopTimes: number[];

function fakeVideoHandle() {
  return { play: vi.fn(), pause: vi.fn(), destroy: vi.fn() };
}

class FakeYouTubePlayerService {
  create = vi.fn().mockResolvedValue(fakeVideoHandle());
}

function activatedRouteStub(queryParams: Params) {
  return { snapshot: { queryParamMap: convertToParamMap(queryParams) } };
}

describe('IntervalTimerComponent', () => {
  let component: IntervalTimerComponent;
  let fixture: ComponentFixture<IntervalTimerComponent>;
  let youtubePlayerService: FakeYouTubePlayerService;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    beepStopTimes = [];
    vi.stubGlobal('AudioContext', FakeAudioContext);
    localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });

    await TestBed.configureTestingModule({
      imports: [IntervalTimerComponent],
      providers: [
        { provide: YouTubePlayerService, useClass: FakeYouTubePlayerService },
        { provide: ActivatedRoute, useValue: activatedRouteStub({}) },
      ],
    }).compileComponents();

    youtubePlayerService = TestBed.inject(YouTubePlayerService) as unknown as FakeYouTubePlayerService;

    fixture = TestBed.createComponent(IntervalTimerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    TestBed.tick();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  /** Selects a saved workout in the dropdown by its (unique) name; unknown names select nothing that exists. */
  function selectByName(name: string) {
    const config = TestBed.inject(IntervalTimerConfigService).findUniqueByName(name);
    (component as any).selectedConfigId.set(config?.id ?? name);
  }

  // These tests drive the wall-clock-based `tick()`/`advancePhase()` logic directly
  // (via manual Date jumps + explicit tick() calls) rather than relying on the real
  // `setInterval` firing under fake timers, since the component's whole design point
  // is that correctness depends only on Date.now() at call time, not on call counts.
  function start(rounds: number, work: number, rest: number) {
    component.rounds.set(rounds);
    component.work.set(work);
    component.rest.set(rest);
    (component as any).toggleTimerStarted();
    TestBed.tick(); // flush manageInterval effect so targetTime is set
  }

  function toggleActive() {
    (component as any).toggleTimerActive();
    TestBed.tick(); // flush manageInterval effect so targetTime is recomputed on resume
  }

  function stop() {
    (component as any).toggleTimerStarted();
    TestBed.tick();
  }

  function advanceAndTick(seconds: number) {
    vi.setSystemTime(Date.now() + seconds * 1000);
    (component as any).tick();
  }

  it('should be created', () => {
    expect(component).toBeTruthy();
  });

  it('enters the rest phase after the first work interval completes', () => {
    start(2, 5, 2);

    advanceAndTick(5);

    expect(component.phase()).toBe('rest');
    expect(component.phaseRemaining()).toBe(2);
    expect(component.currentRound()).toBe(1);
  });

  it('returns to the work phase for the next round after rest completes', () => {
    start(2, 5, 2);

    advanceAndTick(5); // finish work #1 -> rest
    advanceAndTick(2); // finish rest -> work #2

    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(2);
    expect(component.phaseRemaining()).toBe(5);
  });

  it('ends the session after the final work interval with no trailing rest', () => {
    start(2, 5, 2);

    advanceAndTick(5); // work #1 -> rest
    advanceAndTick(2); // rest -> work #2
    advanceAndTick(5); // work #2 -> done

    expect(component.sessionActive()).toBe(false);
    expect(component.isTimerActive()).toBe(false);
    expect(component.phase()).toBe('work');
  });

  it('never enters the rest phase when rest is 0', () => {
    start(3, 3, 0);

    advanceAndTick(3);
    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(2);

    advanceAndTick(3);
    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(3);
  });

  it('beeps with the boundary duration at the end of a rest phase', () => {
    start(2, 5, 2);
    advanceAndTick(5); // into rest, phaseRemaining = 2

    advanceAndTick(1); // phaseRemaining = 1
    advanceAndTick(1); // phaseRemaining = 0 -> boundary beep, transitions to work

    expect(beepStopTimes).toContain(0.5);
  });

  it('resumes counting down from where it was paused', () => {
    start(2, 5, 2);
    advanceAndTick(3); // 3s into work #1, 2s remaining

    expect(component.phase()).toBe('work');
    expect(component.phaseRemaining()).toBe(2);

    toggleActive(); // pause
    vi.setSystemTime(Date.now() + 10_000); // wall-clock time passes while paused
    toggleActive(); // resume: targetTime recomputed from the time left when paused

    advanceAndTick(2); // the remaining 2s of work #1 elapse

    expect(component.phase()).toBe('rest');
  });

  it('keeps the phase end anchored to the wall clock across ticks', () => {
    start(1, 10, 0);

    vi.setSystemTime(Date.now() + 1_500); // tick lands mid-second
    (component as any).tick();
    TestBed.tick(); // flush effects: must not re-anchor targetTime from the rounded remaining
    expect(component.phaseRemaining()).toBe(9);

    vi.setSystemTime(Date.now() + 8_500); // exactly 10s since start
    (component as any).tick();

    expect(component.sessionActive()).toBe(false);
  });

  it('chains the next phase from the scheduled phase end, not from a late tick', () => {
    start(2, 10, 5);

    advanceAndTick(10.4); // tick lands 0.4s after work #1 ended -> rest
    expect(component.phase()).toBe('rest');

    advanceAndTick(4.6); // 15s since start: rest ended exactly now

    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(2);
  });

  it('catches up across phases a very late tick has skipped (e.g. throttled tab)', () => {
    start(2, 10, 5);

    advanceAndTick(16); // work #1 (0-10s) and rest (10-15s) both elapsed

    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(2);
    expect(component.phaseRemaining()).toBe(9);
  });

  it('keeps sub-second precision across pause and resume', () => {
    start(1, 10, 0);
    advanceAndTick(2.5); // 7.5s actually remaining, displayed as 8

    toggleActive(); // pause
    vi.setSystemTime(Date.now() + 10_000);
    toggleActive(); // resume

    advanceAndTick(7.5); // exactly the remaining time

    expect(component.sessionActive()).toBe(false);
  });

  it('starts a fresh session with the full duration after stopping while paused', () => {
    start(1, 10, 0);
    advanceAndTick(7); // 3s left
    toggleActive(); // pause
    stop();

    start(1, 10, 0);
    advanceAndTick(9.5);

    expect(component.sessionActive()).toBe(true);
    expect(component.phaseRemaining()).toBe(1);
  });

  it('resets phase and round to the start when stopped', () => {
    start(2, 5, 2);
    advanceAndTick(5); // into rest

    stop();

    expect(component.phase()).toBe('work');
    expect(component.currentRound()).toBe(1);
    expect(component.sessionActive()).toBe(false);
  });

  describe('intro interval', () => {
    it('starts in the intro phase when an intro duration is configured', () => {
      component.intro.set(10);
      start(2, 5, 2);

      expect(component.phase()).toBe('intro');
      expect(component.phaseRemaining()).toBe(10);
      expect(component.currentRound()).toBe(1);
    });

    it('starts directly in the work phase when intro is 0 (default)', () => {
      component.intro.set(0);
      start(2, 5, 2);

      expect(component.phase()).toBe('work');
      expect(component.phaseRemaining()).toBe(5);
    });

    it('transitions from intro to round 1 of work without incrementing the round', () => {
      component.intro.set(10);
      start(2, 5, 2);

      advanceAndTick(10);

      expect(component.phase()).toBe('work');
      expect(component.currentRound()).toBe(1);
      expect(component.phaseRemaining()).toBe(5);
    });

    it('beeps during the intro phase same as any other phase', () => {
      component.intro.set(5);
      start(2, 5, 2);

      advanceAndTick(2); // phaseRemaining = 3 -> boundary beep

      expect(beepStopTimes).toContain(0.2);
    });
  });

  describe('total duration', () => {
    it('computes rounds of work plus rest between rounds (no rest after the last round)', () => {
      component.rounds.set(4);
      component.work.set(30);
      component.rest.set(10);
      component.intro.set(0);

      expect((component as any).totalDurationLabel()).toBe('2:30');
    });

    it('includes the intro duration', () => {
      component.rounds.set(1);
      component.work.set(30);
      component.rest.set(0);
      component.intro.set(100);

      expect((component as any).totalDurationLabel()).toBe('2:10');
    });

    it('formats seconds with a leading zero', () => {
      component.rounds.set(1);
      component.work.set(65);
      component.rest.set(0);
      component.intro.set(0);

      expect((component as any).totalDurationLabel()).toBe('1:05');
    });

    it('updates live when a setting changes', () => {
      component.rounds.set(1);
      component.work.set(30);
      component.rest.set(0);
      component.intro.set(0);
      fixture.detectChanges();

      component.work.set(45);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('#total-duration')).nativeElement.textContent)
        .toContain('0:45');
    });
  });

  describe('countdown circle styling', () => {
    function circleClasses(): DOMTokenList {
      return fixture.debugElement.query(By.css('#countdown-circle')).nativeElement.classList;
    }

    it('uses the work styling while in the work phase', () => {
      start(2, 5, 2);
      fixture.detectChanges();

      expect(circleClasses()).toContain('bg-success-subtle');
      expect(circleClasses()).not.toContain('bg-info-subtle');
    });

    it('uses distinct rest styling while in the rest phase', () => {
      start(2, 5, 2);
      advanceAndTick(5); // into rest
      fixture.detectChanges();

      expect(circleClasses()).toContain('bg-secondary-subtle');
      expect(circleClasses()).not.toContain('bg-success-subtle');
    });

    it('uses the same styling as rest while in the intro phase', () => {
      component.intro.set(10);
      start(2, 5, 2);
      fixture.detectChanges();

      expect(circleClasses()).toContain('bg-secondary-subtle');
      expect(circleClasses()).not.toContain('bg-success-subtle');
    });

    it('shows a plain "Get Ready" label during the intro phase, without a round prefix', () => {
      component.intro.set(10);
      start(2, 5, 2);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('#phase-label')).nativeElement.textContent).toContain('Get Ready');
      expect(fixture.debugElement.query(By.css('#phase-label')).nativeElement.textContent).not.toContain('Interval');
    });
  });

  describe('exercise text', () => {
    it('shows nothing when the textarea is empty', () => {
      start(2, 5, 0);

      expect((component as any).currentExercise()).toBeNull();
      expect(fixture.debugElement.query(By.css('#exercise-line'))).toBeNull();
    });

    it('renders the exercise text under the round label when set', () => {
      component.exercisesText.set('Push-ups');
      start(2, 5, 0);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('#exercise-line')).nativeElement.textContent).toContain('Push-ups');
    });

    it('reuses a single exercise for every round', () => {
      component.exercisesText.set('Push-ups');
      start(3, 5, 0);

      expect((component as any).currentExercise()).toBe('Push-ups');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('Push-ups');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('Push-ups');
    });

    it('cycles through multiple exercises when there are fewer than rounds', () => {
      component.exercisesText.set('A\nB');
      start(4, 5, 0);

      expect((component as any).currentExercise()).toBe('A');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('B');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('A');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('B');
    });

    it('never references exercises beyond the number of rounds', () => {
      component.exercisesText.set('A\nB\nC\nD\nE');
      start(2, 5, 0);

      expect((component as any).currentExercise()).toBe('A');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('B');
      advanceAndTick(5); // session completes, resets to round 1

      expect(component.sessionActive()).toBe(false);
      expect((component as any).currentExercise()).toBe('Next: A');
    });

    it('falls back to "Staple exercise" for a blank line', () => {
      component.exercisesText.set('A\n\nC');
      start(3, 5, 0);

      expect((component as any).currentExercise()).toBe('A');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('Staple exercise');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('C');
    });

    it('falls back to "Staple exercise" for a whitespace-only line', () => {
      component.exercisesText.set('A\n   \nC');
      start(3, 5, 0);

      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('Staple exercise');
    });

    it('treats a single trailing newline as not adding an extra slot', () => {
      component.exercisesText.set('A\nB\n');
      start(3, 5, 0);

      expect((component as any).currentExercise()).toBe('A');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('B');
      advanceAndTick(5);
      expect((component as any).currentExercise()).toBe('A');
    });

    it('shows a preview of the next round\'s exercise during rest', () => {
      component.exercisesText.set('A\nB');
      start(3, 5, 2);

      advanceAndTick(5); // into rest before round 2

      expect(component.phase()).toBe('rest');
      expect((component as any).currentExercise()).toBe('Next: B');
    });

    it('shows the fallback with the "Next:" prefix during rest when the upcoming slot is blank', () => {
      component.exercisesText.set('A\n\n');
      start(2, 5, 2);

      advanceAndTick(5); // into rest before round 2

      expect((component as any).currentExercise()).toBe('Next: Staple exercise');
    });

    it('shows a "Next:" preview of round 1\'s exercise during the intro phase', () => {
      component.exercisesText.set('A\nB');
      component.intro.set(10);
      start(2, 5, 2);

      expect(component.phase()).toBe('intro');
      expect((component as any).currentExercise()).toBe('Next: A');
    });

    it('shows a "Next:" preview of round 1\'s exercise before the session is started', () => {
      component.exercisesText.set('A\nB');

      expect((component as any).currentExercise()).toBe('Next: A');
    });

    it('switches from the "Next:" preview to the plain work-phase label once started', () => {
      component.exercisesText.set('A\nB');
      expect((component as any).currentExercise()).toBe('Next: A');

      start(2, 5, 0);

      expect((component as any).currentExercise()).toBe('A');
    });
  });

  describe('video', () => {
    function circleContainerQuery() {
      return fixture.debugElement.query(By.css('#video-panel'));
    }

    it('does not render the video panel when no video URL is set', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      expect(circleContainerQuery()).toBeNull();
    });

    it('does not render the video panel when the URL is not a valid YouTube URL', () => {
      component.videoUrl.set('https://example.com/not-youtube');
      start(2, 5, 0);
      fixture.detectChanges();

      expect(circleContainerQuery()).toBeNull();
    });

    it('does not render the video panel before the session starts, even with a valid URL', () => {
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');
      fixture.detectChanges();

      expect(circleContainerQuery()).toBeNull();
      expect(youtubePlayerService.create).not.toHaveBeenCalled();
    });

    it('creates and plays a player once the session starts with a valid video URL', async () => {
      const handle = fakeVideoHandle();
      youtubePlayerService.create.mockResolvedValue(handle);
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');

      start(2, 5, 0);
      fixture.detectChanges();
      await Promise.resolve();
      await Promise.resolve();

      expect(circleContainerQuery()).not.toBeNull();
      expect(youtubePlayerService.create).toHaveBeenCalledWith(expect.anything(), 'lhAEvAOPsiU', 0);
      expect(handle.play).toHaveBeenCalled();
    });

    it('starts the video from the timestamp in the URL', () => {
      component.videoUrl.set('https://youtu.be/lhAEvAOPsiU?t=148');

      start(2, 5, 0);
      fixture.detectChanges();

      expect(youtubePlayerService.create).toHaveBeenCalledWith(expect.anything(), 'lhAEvAOPsiU', 148);
    });

    it('destroys the player when the session stops', async () => {
      const handle = fakeVideoHandle();
      youtubePlayerService.create.mockResolvedValue(handle);
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');

      start(2, 5, 0);
      fixture.detectChanges();
      await Promise.resolve();
      await Promise.resolve();

      stop();
      fixture.detectChanges();

      expect(handle.destroy).toHaveBeenCalled();
    });

    it('destroys a player that finishes loading after the session already stopped', async () => {
      const handle = fakeVideoHandle();
      let resolveCreate!: (h: ReturnType<typeof fakeVideoHandle>) => void;
      youtubePlayerService.create.mockReturnValue(new Promise((resolve) => (resolveCreate = resolve)));
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');

      start(2, 5, 0);
      fixture.detectChanges();
      expect(youtubePlayerService.create).toHaveBeenCalled();

      stop(); // stopped while the YouTube API is still loading
      fixture.detectChanges();

      resolveCreate(handle);
      await Promise.resolve();
      await Promise.resolve();

      expect(handle.play).not.toHaveBeenCalled();
      expect(handle.destroy).toHaveBeenCalled();
    });

    it('pauses and resumes the video in sync with the timer', async () => {
      const handle = fakeVideoHandle();
      youtubePlayerService.create.mockResolvedValue(handle);
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');

      start(2, 5, 0);
      fixture.detectChanges();
      await Promise.resolve();
      await Promise.resolve();

      toggleActive(); // pause
      expect(handle.pause).toHaveBeenCalled();

      toggleActive(); // resume
      expect(handle.play).toHaveBeenCalledTimes(2); // initial autoplay + resume
    });
  });

  describe('configuration visibility while running', () => {
    const configurationSelectors = [
      '#rounds',
      '#work',
      '#rest',
      '#intro',
      '#total-duration',
      '#folder-name',
      '#savedConfigs',
      '#newConfigName',
      '#copy-config-link',
      '#export-config',
      '#export-folder',
      '#exercises',
      '#videoUrl',
      '#description',
    ];

    function visible(selector: string) {
      return fixture.debugElement.query(By.css(selector)) !== null;
    }

    it('shows all configuration controls before the session starts', () => {
      for (const selector of configurationSelectors) {
        expect(visible(selector), selector).toBe(true);
      }
    });

    it('hides all configuration controls, including Copy Link, while running', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      for (const selector of configurationSelectors) {
        expect(visible(selector), selector).toBe(false);
      }
    });

    it('keeps them hidden while paused', () => {
      start(2, 5, 0);
      toggleActive(); // pause
      fixture.detectChanges();

      for (const selector of configurationSelectors) {
        expect(visible(selector), selector).toBe(false);
      }
    });

    it('keeps the session controls and the sound toggle visible while running', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      expect(visible('#toggle-started')).toBe(true);
      expect(visible('#toggle-active')).toBe(true);
      expect(visible('input[name="playSound"]')).toBe(true);
    });

    it('places the session controls under the countdown while running', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      const display = fixture.debugElement.query(By.css('#timer-display'));
      expect(display.query(By.css('#toggle-started'))).not.toBeNull();
      expect(display.query(By.css('#toggle-active'))).not.toBeNull();
      expect(display.query(By.css('input[name="playSound"]'))).not.toBeNull();
    });

    it('keeps the session controls in the settings row, not under the countdown, when stopped', () => {
      const display = fixture.debugElement.query(By.css('#timer-display'));
      expect(display.query(By.css('#toggle-started'))).toBeNull();
      expect(visible('#toggle-started')).toBe(true);
    });

    it('omits the side panel when there is no exercise or video to show', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      expect(visible('#side-panel')).toBe(false);
    });

    it('shows the side panel when there is an exercise to show', () => {
      component.exercisesText.set('Push-ups');
      start(2, 5, 0);
      fixture.detectChanges();

      expect(visible('#side-panel')).toBe(true);
    });

    it('shows the configuration controls again after stopping', () => {
      start(2, 5, 0);
      fixture.detectChanges();
      stop();
      fixture.detectChanges();

      for (const selector of configurationSelectors) {
        expect(visible(selector), selector).toBe(true);
      }
    });

    it('shows the configuration controls again when the session completes', () => {
      start(1, 5, 0);
      fixture.detectChanges();
      advanceAndTick(5); // last work interval ends -> session complete
      fixture.detectChanges();

      for (const selector of configurationSelectors) {
        expect(visible(selector), selector).toBe(true);
      }
    });
  });

  describe('heading', () => {
    function heading(): string {
      fixture.detectChanges();
      return fixture.debugElement.query(By.css('#timer-title')).nativeElement.textContent.trim();
    }

    function loadSavedWorkout(name: string) {
      TestBed.inject(IntervalTimerConfigService).save({
        id: 'p1', folderId: 'default', name,
        rounds: 2,
        work: 5,
        rest: 0,
        playSound: true,
      });
      selectByName(name);
      (component as any).loadSelectedConfig();
    }

    it('shows "Interval Timer" before the session starts, even with a workout loaded', () => {
      loadSavedWorkout('Chest Day');

      expect(heading()).toBe('Interval Timer');
    });

    it('shows the loaded workout name while running', () => {
      loadSavedWorkout('Chest Day');
      start(2, 5, 0);

      expect(heading()).toBe('Chest Day');
    });

    it('shows "Interval Timer" while running when no workout is loaded', () => {
      start(2, 5, 0);

      expect(heading()).toBe('Interval Timer');
    });

    it('shows "Interval Timer" while running when a workout is only selected, not loaded', () => {
      TestBed.inject(IntervalTimerConfigService).save({
        id: 'p1', folderId: 'default', name: 'Chest Day', rounds: 2, work: 5, rest: 0, playSound: true,
      });
      selectByName('Chest Day');
      start(2, 5, 0);

      expect(heading()).toBe('Interval Timer');
    });

    it('goes back to "Interval Timer" after stopping', () => {
      loadSavedWorkout('Chest Day');
      start(2, 5, 0);
      stop();

      expect(heading()).toBe('Interval Timer');
    });
  });

  it('allows up to 120 rounds', () => {
    const rounds = fixture.nativeElement.querySelector('#rounds') as HTMLInputElement;
    expect(rounds.max).toBe('120');
  });

  describe('reset', () => {
    it('restores all settings to their default values', () => {
      component.rounds.set(3);
      component.work.set(45);
      component.rest.set(15);
      component.playSound.set(false);
      component.exercisesText.set('A\nB');
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');
      component.description.set('Bands');
      component.intro.set(30);
      (component as any).newConfigName.set('foo');
      selectByName('bar');

      (component as any).resetSettings();

      expect(component.rounds()).toBe(10);
      expect(component.work()).toBe(30);
      expect(component.rest()).toBe(0);
      expect(component.playSound()).toBe(true);
      expect(component.exercisesText()).toBe('');
      expect(component.videoUrl()).toBe('');
      expect(component.description()).toBe('');
      expect(component.intro()).toBe(0);
      expect((component as any).newConfigName()).toBe('');
      expect((component as any).selectedConfigId()).toBe('');
    });

    it('requires at least one round', () => {
      const roundsInput = fixture.debugElement.query(By.css('#rounds')).nativeElement;
      expect(roundsInput.getAttribute('min')).toBe('1');
    });

    it('hides the reset button while the session is running', () => {
      start(2, 5, 0);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('#reset-settings'))).toBeNull();
    });

    it('renders an enabled reset button when the session is not running', () => {
      fixture.detectChanges();

      const resetButton = fixture.debugElement.query(By.css('#reset-settings')).nativeElement;
      expect(resetButton.disabled).toBe(false);
    });
  });

  describe('folders', () => {
    let configService: IntervalTimerConfigService;

    beforeEach(() => {
      configService = TestBed.inject(IntervalTimerConfigService);
    });

    const el = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
      fixture.debugElement.query(By.css(selector))?.nativeElement ?? null;

    function click(selector: string) {
      el(selector)!.click();
      fixture.detectChanges();
    }

    function choose(value: string) {
      const select = el<HTMLSelectElement>('#folder-select')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    function type(selector: string, value: string) {
      const input = el<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    const folderName = () => el('#folder-name')?.textContent?.trim();
    const optionValues = (selector: string) =>
      Array.from(el<HTMLSelectElement>(selector)!.options).map(o => o.value);
    const workoutNames = () =>
      Array.from(el<HTMLSelectElement>('#savedConfigs')!.options)
        .filter(o => o.value)
        .map(o => o.textContent?.trim());

    function preset(id: string, name: string, folderId = 'default') {
      return { id, folderId, name, rounds: 1, work: 10, rest: 0, playSound: true };
    }

    function kettlebellWithTwoWorkouts(): string {
      const folder = configService.createFolder('Kettlebell')!;
      configService.save(preset('s', 'Swing', folder.id));
      configService.save(preset('g', 'Goblet', folder.id));
      configService.save(preset('t', 'Tabata'));
      fixture.detectChanges();
      return folder.id;
    }

    it('shows the open folder as text, with the dropdown behind the edit toggle', () => {
      expect(folderName()).toBe('📁 My workouts');
      expect(el('#folder-select')).toBeNull();

      click('#folder-edit-toggle');
      expect(el('#folder-select')).not.toBeNull();

      click('#folder-edit-toggle');
      expect(el('#folder-select')).toBeNull();
      expect(folderName()).toBe('📁 My workouts');
    });

    it('opens the chosen folder and lists only its workouts', () => {
      const id = kettlebellWithTwoWorkouts();
      expect(workoutNames()).toEqual(['Tabata']);

      click('#folder-edit-toggle');
      choose(id);

      expect(el('#folder-select')).toBeNull();
      expect(folderName()).toBe('📁 Kettlebell');
      expect(workoutNames()).toEqual(['Goblet', 'Swing']);
    });

    it('creates a folder inline and opens it', () => {
      click('#folder-edit-toggle');
      choose('__new');
      type('#folder-name-input', 'Kettlebell');
      click('#folder-ok');

      expect(folderName()).toBe('📁 Kettlebell');
      expect(el('#folder-name-input')).toBeNull();
      expect(el('#folder-empty-hint')?.textContent?.trim()).toBe('No workouts in this folder yet');
      expect(configService.folders().map(f => f.name)).toEqual(['My workouts', 'Kettlebell']);
    });

    it('cancels creating a folder', () => {
      click('#folder-edit-toggle');
      choose('__new');
      type('#folder-name-input', 'Kettlebell');
      click('#folder-cancel');

      expect(folderName()).toBe('📁 My workouts');
      expect(configService.folders()).toHaveLength(1);
    });

    it('keeps the name field open when the folder name is refused', () => {
      click('#folder-edit-toggle');
      choose('__new');
      type('#folder-name-input', 'my workouts');
      click('#folder-ok');

      expect(el('#folder-name-input')).not.toBeNull();
      expect(configService.folders()).toHaveLength(1);
    });

    it('renames the open folder, starting from its name', () => {
      const id = kettlebellWithTwoWorkouts();
      configService.openFolder(id);
      fixture.detectChanges();

      click('#folder-edit-toggle');
      choose('__rename');
      expect(el<HTMLInputElement>('#folder-name-input')!.value).toBe('Kettlebell');
      type('#folder-name-input', 'KB');
      click('#folder-ok');

      expect(folderName()).toBe('📁 KB');
    });

    it('asks before deleting a folder and its workouts', () => {
      const id = kettlebellWithTwoWorkouts();
      configService.openFolder(id);
      fixture.detectChanges();

      click('#folder-edit-toggle');
      choose('__delete');
      expect(el('#folder-delete-message')?.textContent?.trim()).toBe('Delete folder Kettlebell and its 2 workouts?');
      click('#folder-delete-confirm');

      expect(folderName()).toBe('📁 My workouts');
      expect(configService.configs().map(c => c.name)).toEqual(['Tabata']);
    });

    it('words the delete question for one and for no workouts', () => {
      const folder = configService.createFolder('Kettlebell')!;
      configService.openFolder(folder.id);
      fixture.detectChanges();
      click('#folder-edit-toggle');
      choose('__delete');
      expect(el('#folder-delete-message')?.textContent?.trim()).toBe('Delete folder Kettlebell?');
      click('#folder-cancel');

      configService.save(preset('s', 'Swing', folder.id));
      fixture.detectChanges();
      click('#folder-edit-toggle');
      choose('__delete');
      expect(el('#folder-delete-message')?.textContent?.trim()).toBe('Delete folder Kettlebell and its 1 workout?');
    });

    it('offers no rename or delete for the default folder', () => {
      const id = kettlebellWithTwoWorkouts();

      click('#folder-edit-toggle');
      expect(optionValues('#folder-select')).toEqual(['default', id, '__new']);

      choose(id);
      click('#folder-edit-toggle');
      expect(optionValues('#folder-select')).toEqual(['default', id, '__new', '__rename', '__delete']);
    });

    describe('when the library changes underneath (sync, connect, disconnect)', () => {
      const selected = () => (component as any).selectedConfigId();
      const loaded = () => (component as any).loadedId();

      function loadWorkout(id: string) {
        (component as any).selectedConfigId.set(id);
        (component as any).loadSelectedConfig();
        TestBed.tick();
      }

      it('clears the selection and unloads when the open folder is deleted', () => {
        const id = kettlebellWithTwoWorkouts();
        configService.openFolder(id);
        loadWorkout('s');

        configService.removeFolder(id);
        TestBed.tick();

        expect(selected()).toBe('');
        expect(loaded()).toBeNull();
        expect((component as any).rememberedName()).toBe('');
      });

      it('unloads like a folder switch when another folder opens', () => {
        const id = kettlebellWithTwoWorkouts();
        loadWorkout('t');

        configService.openFolder(id);
        TestBed.tick();

        expect(selected()).toBe('');
        expect(loaded()).toBeNull();
        expect((component as any).rememberedName()).toBe('Tabata');
      });

      it('clears a selected workout that was deleted', () => {
        configService.save(preset('t', 'Tabata'));
        (component as any).selectedConfigId.set('t');
        TestBed.tick();

        configService.remove('t');
        TestBed.tick();

        expect(selected()).toBe('');
      });

      it('keeps a valid selection and loaded workout', () => {
        const id = kettlebellWithTwoWorkouts();
        configService.openFolder(id);
        loadWorkout('g');

        configService.save(preset('x', 'Extra', id));
        TestBed.tick();

        expect(selected()).toBe('g');
        expect(loaded()).toBe('g');
      });
    });

    it('hides the workout controls until the folder control is back in read mode', () => {
      const workoutControls = () => [el('#savedConfigs'), el('#newConfigName'), el('#save-config')];
      expect(workoutControls().every(e => e !== null)).toBe(true);

      click('#folder-edit-toggle');
      expect(workoutControls()).toEqual([null, null, null]);

      choose('__new');
      type('#folder-name-input', 'Kettlebell');
      expect(workoutControls()).toEqual([null, null, null]);

      click('#folder-ok');
      expect(workoutControls().every(e => e !== null)).toBe(true);
      expect(folderName()).toBe('📁 Kettlebell');
    });

    it('lists workouts by id in the dropdown', () => {
      configService.save(preset('t', 'Tabata'));
      fixture.detectChanges();

      expect(optionValues('#savedConfigs')).toEqual(['', 't']);
    });
  });

  describe('saved configurations', () => {
    it('saves the current settings under the typed name', () => {
      component.rounds.set(8);
      component.work.set(20);
      component.rest.set(5);
      component.playSound.set(false);
      (component as any).newConfigName.set('My Config');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('My Config')).toEqual({
        id: expect.any(String),
        folderId: 'default',
        name: 'My Config',
        rounds: 8,
        work: 20,
        rest: 5,
        playSound: false,
        exercises: '',
        videoUrl: '',
        description: '',
        intro: 0,
      });
    });

    it('updates the loaded workout, keeping its name, when no name is typed', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p2', folderId: 'default', name: 'MyWorkout', rounds: 5, work: 20, rest: 0, playSound: true });
      selectByName('MyWorkout');
      (component as any).loadSelectedConfig();
      component.rounds.set(9);
      (component as any).newConfigName.set('');

      (component as any).saveCurrentConfig();

      expect(configService.configs()).toHaveLength(1);
      expect(configService.load('p2')?.rounds).toBe(9);
      expect(configService.load('p2')?.name).toBe('MyWorkout');
    });

    it('does not update a workout that is only selected, not loaded', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p2', folderId: 'default', name: 'MyWorkout', rounds: 5, work: 20, rest: 0, playSound: true });
      selectByName('MyWorkout');
      component.rounds.set(9);

      (component as any).saveCurrentConfig();

      expect(configService.configs()).toHaveLength(2);
      expect(configService.load('p2')?.rounds).toBe(5);
    });

    it('generates a pattern-based name when the name field is left blank and rest is 0', () => {
      component.rounds.set(10);
      component.work.set(30);
      component.rest.set(0);
      (component as any).newConfigName.set('');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('10x30')).toBeTruthy();
    });

    it('generates a pattern-based name including rest when rest is greater than 0', () => {
      component.rounds.set(10);
      component.work.set(30);
      component.rest.set(10);
      (component as any).newConfigName.set('');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('10x30/10')).toBeTruthy();
    });

    it('includes the get-ready time in the generated name when it is greater than 0', () => {
      component.rounds.set(10);
      component.work.set(30);
      component.rest.set(10);
      component.intro.set(10);
      (component as any).newConfigName.set('');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('10x30/10 (10s get ready)')).toBeTruthy();
    });

    it('marks a silent workout in the generated name', () => {
      component.rounds.set(10);
      component.work.set(30);
      component.rest.set(0);
      component.playSound.set(false);

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('10x30 (silent)')).toBeTruthy();
    });

    it('loads a saved configuration into the settings signals', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p3', folderId: 'default', name: 'Saved', rounds: 6, work: 40, rest: 15, playSound: false });
      selectByName('Saved');

      (component as any).loadSelectedConfig();

      expect(component.rounds()).toBe(6);
      expect(component.work()).toBe(40);
      expect(component.rest()).toBe(15);
      expect(component.playSound()).toBe(false);
    });

    it('removes the selected configuration on delete', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p4', folderId: 'default', name: 'ToDelete', rounds: 1, work: 1, rest: 0, playSound: true });
      selectByName('ToDelete');

      (component as any).deleteSelectedConfig();

      expect(configService.findUniqueByName('ToDelete')).toBeUndefined();
      expect((component as any).selectedConfigId()).toBe('');
    });

    describe('save rules', () => {
      let configService: IntervalTimerConfigService;

      beforeEach(() => {
        configService = TestBed.inject(IntervalTimerConfigService);
        configService.save({ id: 'tabata', folderId: 'default', name: 'Tabata', rounds: 8, work: 20, rest: 10, playSound: true });
        fixture.detectChanges();
      });

      const button = (selector: string) => fixture.debugElement.query(By.css(selector));

      function loadTabata() {
        selectByName('Tabata');
        (component as any).loadSelectedConfig();
        fixture.detectChanges();
      }

      it('offers only Save while nothing is loaded, and saves under the generated name', () => {
        expect(button('#save-config')).not.toBeNull();
        expect(button('#save-config-as-new')).toBeNull();

        (component as any).saveCurrentConfig();

        const saved = configService.findUniqueByName('10x30');
        expect(saved?.folderId).toBe('default');
        expect(saved?.id).not.toBe('tabata');
      });

      it('renames the loaded workout in place when a name is typed', () => {
        loadTabata();
        expect(button('#save-config-as-new')).not.toBeNull();
        (component as any).newConfigName.set('Tabata EMOM');

        (component as any).saveCurrentConfig();

        expect(configService.configs()).toHaveLength(1);
        expect(configService.load('tabata')?.name).toBe('Tabata EMOM');
        expect((component as any).newConfigName()).toBe('');
      });

      it('saves a loaded workout as a new one, auto-renamed in the same folder', () => {
        loadTabata();

        (component as any).saveAsNewConfig();

        expect(configService.configs()).toHaveLength(2);
        const copy = configService.findUniqueByName('Tabata (2)');
        expect(copy?.id).not.toBe('tabata');
        expect(copy?.folderId).toBe('default');
        expect((component as any).selectedConfigId()).toBe(copy?.id);
      });

      it('unloads on folder switch; Save then copies the workout, keeping its name', () => {
        const kb = configService.createFolder('Kettlebell')!;
        loadTabata();

        (component as any).switchFolder(kb.id);
        fixture.detectChanges();
        expect(button('#save-config-as-new')).toBeNull();
        (component as any).saveCurrentConfig();

        expect(configService.load('tabata')?.folderId).toBe('default');
        const copies = configService.configs().filter(c => c.folderId === kb.id);
        expect(copies.map(c => c.name)).toEqual(['Tabata']);
        expect(copies[0].id).not.toBe('tabata');
      });

      it('forgets the loaded name after Reset', () => {
        loadTabata();

        (component as any).resetSettings();
        (component as any).saveCurrentConfig();

        expect(configService.findUniqueByName('10x30')).toBeTruthy();
        expect(configService.load('tabata')?.rounds).toBe(8);
      });

      it('unloads the workout when it is deleted', () => {
        loadTabata();

        (component as any).deleteSelectedConfig();
        fixture.detectChanges();

        expect(button('#save-config-as-new')).toBeNull();
        (component as any).saveCurrentConfig();
        expect(configService.findUniqueByName('8x20/10')).toBeTruthy();
      });

      it('unloads the workout when its folder is deleted', () => {
        const kb = configService.createFolder('Kettlebell')!;
        configService.save({ id: 'swing', folderId: kb.id, name: 'Swing', rounds: 3, work: 30, rest: 0, playSound: true });
        (component as any).switchFolder(kb.id);
        selectByName('Swing');
        (component as any).loadSelectedConfig();

        (component as any).confirmFolderDelete();
        fixture.detectChanges();

        expect(button('#save-config-as-new')).toBeNull();
        (component as any).saveCurrentConfig();
        expect(configService.findUniqueByName('3x30')?.folderId).toBe('default');
      });
    });

    it('exposes the saved configs list reactively', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);

      configService.save({ id: 'p5', folderId: 'default', name: 'A', rounds: 1, work: 1, rest: 0, playSound: true });

      expect((component as any).savedConfigs()).toEqual([
        { id: 'p5', folderId: 'default', name: 'A', rounds: 1, work: 1, rest: 0, playSound: true },
      ]);
    });

    it('includes the exercise text when saving', () => {
      component.rounds.set(4);
      component.work.set(20);
      component.rest.set(5);
      component.exercisesText.set('A\nB');
      (component as any).newConfigName.set('WithExercises');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('WithExercises')?.exercises).toBe('A\nB');
    });

    it('restores the exercise text on load', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p6', folderId: 'default', name: 'WithExercises', rounds: 4, work: 20, rest: 5, playSound: true, exercises: 'X\nY' });
      selectByName('WithExercises');

      (component as any).loadSelectedConfig();

      expect(component.exercisesText()).toBe('X\nY');
    });

    it('resets the exercise text to empty when loading a config saved before this field existed', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p7', folderId: 'default', name: 'Legacy', rounds: 5, work: 25, rest: 0, playSound: true });
      component.exercisesText.set('leftover text');
      selectByName('Legacy');

      (component as any).loadSelectedConfig();

      expect(component.exercisesText()).toBe('');
    });

    it('includes the video URL when saving', () => {
      component.rounds.set(4);
      component.work.set(20);
      component.rest.set(5);
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');
      (component as any).newConfigName.set('WithVideo');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('WithVideo')?.videoUrl).toBe('https://www.youtube.com/watch?v=lhAEvAOPsiU');
    });

    it('restores the video URL on load', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({
        id: 'p8', folderId: 'default', name: 'WithVideo',
        rounds: 4,
        work: 20,
        rest: 5,
        playSound: true,
        videoUrl: 'https://www.youtube.com/watch?v=lhAEvAOPsiU',
      });
      selectByName('WithVideo');

      (component as any).loadSelectedConfig();

      expect(component.videoUrl()).toBe('https://www.youtube.com/watch?v=lhAEvAOPsiU');
    });

    it('resets the video URL to empty when loading a config saved before this field existed', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p9', folderId: 'default', name: 'Legacy', rounds: 5, work: 25, rest: 0, playSound: true });
      component.videoUrl.set('https://www.youtube.com/watch?v=lhAEvAOPsiU');
      selectByName('Legacy');

      (component as any).loadSelectedConfig();

      expect(component.videoUrl()).toBe('');
    });

    it('saves and restores the description', () => {
      component.description.set('Kettlebell 16 kg, mat');
      (component as any).newConfigName.set('WithNotes');
      (component as any).saveCurrentConfig();
      component.description.set('');
      selectByName('WithNotes');

      (component as any).loadSelectedConfig();

      expect(component.description()).toBe('Kettlebell 16 kg, mat');
    });

    it('clears the description when loading a config saved without one', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p10', folderId: 'default', name: 'Legacy', rounds: 5, work: 25, rest: 0, playSound: true });
      component.description.set('Bands');
      selectByName('Legacy');

      (component as any).loadSelectedConfig();

      expect(component.description()).toBe('');
    });

    it('includes the intro duration when saving', () => {
      component.rounds.set(4);
      component.work.set(20);
      component.rest.set(5);
      component.intro.set(15);
      (component as any).newConfigName.set('WithIntro');

      (component as any).saveCurrentConfig();

      const configService = TestBed.inject(IntervalTimerConfigService);
      expect(configService.findUniqueByName('WithIntro')?.intro).toBe(15);
    });

    it('restores the intro duration on load', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p11', folderId: 'default', name: 'WithIntro', rounds: 4, work: 20, rest: 5, playSound: true, intro: 15 });
      selectByName('WithIntro');

      (component as any).loadSelectedConfig();

      expect(component.intro()).toBe(15);
    });

    it('resets the intro duration to 0 when loading a config saved before this field existed', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p12', folderId: 'default', name: 'Legacy', rounds: 5, work: 25, rest: 0, playSound: true });
      component.intro.set(15);
      selectByName('Legacy');

      (component as any).loadSelectedConfig();

      expect(component.intro()).toBe(0);
    });
  });

  describe('copy link', () => {
    it('copies a URL with the selected workout id as the ?config= param', async () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p13', folderId: 'default', name: 'My Workout', rounds: 5, work: 20, rest: 0, playSound: true });
      selectByName('My Workout');

      await (component as any).copyConfigLink();

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${location.origin}${location.pathname}?config=p13`);
    });

    it('shows a success alert after copying', async () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p14', folderId: 'default', name: 'My Workout', rounds: 5, work: 20, rest: 0, playSound: true });
      selectByName('My Workout');
      const alertService = TestBed.inject(AlertService);
      const showAlertSpy = vi.spyOn(alertService, 'showAlert');

      await (component as any).copyConfigLink();

      expect(showAlertSpy).toHaveBeenCalledWith({ type: 'success', text: 'Link copied!' });
    });

    it('renders a copy-link button that is disabled when no config is selected', () => {
      fixture.detectChanges();

      const button = fixture.debugElement.query(By.css('#copy-config-link')).nativeElement;
      expect(button.disabled).toBe(true);
    });

    it('renders an enabled copy-link button once a config is selected', () => {
      const configService = TestBed.inject(IntervalTimerConfigService);
      configService.save({ id: 'p15', folderId: 'default', name: 'My Workout', rounds: 5, work: 20, rest: 0, playSound: true });
      selectByName('My Workout');
      fixture.detectChanges();

      const button = fixture.debugElement.query(By.css('#copy-config-link')).nativeElement;
      expect(button.disabled).toBe(false);
    });
  });

  describe('export and import', () => {
    const button = (selector: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector);
    const workout = { id: 'x1', folderId: 'default', name: 'My Workout', rounds: 5, work: 20, rest: 0, playSound: true };
    let configService: IntervalTimerConfigService;

    beforeEach(() => {
      configService = TestBed.inject(IntervalTimerConfigService);
      configService.save(workout);
      fixture.detectChanges();
    });

    it('exports the selected workout', () => {
      const exportPreset = vi.spyOn(configService, 'exportPreset').mockReturnValue(undefined);
      expect(button('#export-config')!.disabled).toBe(true);

      selectByName('My Workout');
      fixture.detectChanges();
      button('#export-config')!.click();

      expect(exportPreset).toHaveBeenCalledExactlyOnceWith('x1');
    });

    it('hides the export and import buttons while a folder is being chosen', () => {
      button('#folder-edit-toggle')!.click();
      fixture.detectChanges();

      expect(button('#export-config')).toBeNull();
      expect(button('#export-folder')).toBeNull();
      expect(button('#import-workouts')).toBeNull();
    });

    it('opens the imported folder and unloads a workout of another folder', async () => {
      selectByName('My Workout');
      (component as any).loadSelectedConfig();
      const { name, rounds, work, rest, playSound } = workout;
      const text = JSON.stringify({
        format: 'interval-timer-workouts',
        version: 1,
        folder: 'Legs',
        presets: [{ name, rounds, work, rest, playSound }],
      });

      await configService.importFile({ size: text.length, text: () => Promise.resolve(text) });
      fixture.detectChanges();
      TestBed.tick();

      expect(button('#folder-name')!.textContent).toContain('Legs');
      expect((component as any).loadedConfig()).toBeUndefined();
      expect((component as any).selectedConfigId()).toBe('');
    });
  });

  describe('config URL param', () => {
    function createWithQueryParams(queryParams: Params) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [IntervalTimerComponent],
        providers: [
          { provide: YouTubePlayerService, useClass: FakeYouTubePlayerService },
          { provide: ActivatedRoute, useValue: activatedRouteStub(queryParams) },
        ],
      });
      return TestBed.createComponent(IntervalTimerComponent).componentInstance;
    }

    it('loads the config named in the ?config= query param on init', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [IntervalTimerComponent],
        providers: [
          { provide: YouTubePlayerService, useClass: FakeYouTubePlayerService },
          { provide: ActivatedRoute, useValue: activatedRouteStub({ config: 'FromUrl' }) },
        ],
      });
      TestBed.inject(IntervalTimerConfigService).save({
        id: 'p16', folderId: 'default', name: 'FromUrl', rounds: 7, work: 15, rest: 5, playSound: true,
      });

      const freshComponent = TestBed.createComponent(IntervalTimerComponent).componentInstance;

      expect(freshComponent.rounds()).toBe(7);
      expect(freshComponent.work()).toBe(15);
      expect(freshComponent.rest()).toBe(5);
    });

    it("loads the workout with the id in ?config=, opening its folder", () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [IntervalTimerComponent],
        providers: [
          { provide: YouTubePlayerService, useClass: FakeYouTubePlayerService },
          { provide: ActivatedRoute, useValue: activatedRouteStub({ config: 'swing' }) },
        ],
      });
      const configService = TestBed.inject(IntervalTimerConfigService);
      const kb = configService.createFolder('Kettlebell')!;
      configService.save({ id: 'swing', folderId: kb.id, name: 'Swing', rounds: 3, work: 30, rest: 0, playSound: true });

      const freshComponent = TestBed.createComponent(IntervalTimerComponent).componentInstance;

      expect(freshComponent.rounds()).toBe(3);
      expect(configService.openFolderId()).toBe(kb.id);
      expect((freshComponent as any).selectedConfigId()).toBe('swing');
      expect((freshComponent as any).loadedId()).toBe('swing');
    });

    it('loads nothing for an old name link when two workouts share the name', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [IntervalTimerComponent],
        providers: [
          { provide: YouTubePlayerService, useClass: FakeYouTubePlayerService },
          { provide: ActivatedRoute, useValue: activatedRouteStub({ config: 'Tabata' }) },
        ],
      });
      const configService = TestBed.inject(IntervalTimerConfigService);
      const kb = configService.createFolder('Kettlebell')!;
      configService.save({ id: 'a', folderId: 'default', name: 'Tabata', rounds: 3, work: 30, rest: 0, playSound: true });
      configService.save({ id: 'b', folderId: kb.id, name: 'Tabata', rounds: 4, work: 30, rest: 0, playSound: true });

      const freshComponent = TestBed.createComponent(IntervalTimerComponent).componentInstance;

      expect(freshComponent.rounds()).toBe(10);
      expect((freshComponent as any).loadedId()).toBeNull();
    });

    it('silently ignores an unknown config name in the query param', () => {
      const freshComponent = createWithQueryParams({ config: 'DoesNotExist' });

      expect(freshComponent.rounds()).toBe(10);
      expect(freshComponent.work()).toBe(30);
      expect(freshComponent.rest()).toBe(0);
    });

    it('leaves defaults untouched when no config param is present', () => {
      const freshComponent = createWithQueryParams({});

      expect(freshComponent.rounds()).toBe(10);
    });
  });
});
