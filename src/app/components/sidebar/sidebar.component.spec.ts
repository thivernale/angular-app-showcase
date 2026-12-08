import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { buildVersion, SidebarComponent } from './sidebar.component';

describe('SidebarComponent', () => {
  let component: SidebarComponent;
  let fixture: ComponentFixture<SidebarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(SidebarComponent, {
      /*bindings: [
        inputBinding('isSidebarCollapsed', () => false),
        outputBinding('toggleSidebarCollapsed', () => new OutputEmitterRef<boolean>())
      ]*/
    });
    fixture.componentRef.setInput('isSidebarCollapsed', false);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should toggle the isSidebarCollapsed state and emit the new value', () => {
    // const mockToggleSidebarCollapsed = TestBed.runInInjectionContext(() => new OutputEmitterRef<boolean>());
    // component.toggleSidebarCollapsed = mockToggleSidebarCollapsed;

    const emitSpy = vi.spyOn(component.toggleSidebarCollapsed, 'emit');

    // Test case: When isSidebarCollapsed is false
    fixture.componentRef.setInput('isSidebarCollapsed', false);
    component.toggleSidebar();
    expect(emitSpy).toHaveBeenCalledWith(true);

    // Test case: When isSidebarCollapsed is true
    fixture.componentRef.setInput('isSidebarCollapsed', true);
    component.toggleSidebar();
    expect(emitSpy).toHaveBeenCalledWith(false);
  });

  it('should show "dev" as the version of a local build', () => {
    const version = fixture.nativeElement.querySelector('[data-testid="app-version"]');
    expect(version.textContent.trim()).toBe('dev');
    expect(version.querySelector('a')).toBeNull();
  });
});

describe('buildVersion', () => {
  it('should show the short commit and date of a deployed build', () => {
    const sha = '0123456789abcdef0123456789abcdef01234567';
    expect(
      buildVersion({ buildCommit: sha, buildCommitUrl: `https://example.com/commit/${sha}`, buildDate: '2026-12-09' }),
    ).toEqual({
      label: '0123456',
      date: '2026-12-09',
      commitUrl: `https://example.com/commit/${sha}`,
      title: `Version ${sha}, built 2026-12-09`,
    });
  });
});
