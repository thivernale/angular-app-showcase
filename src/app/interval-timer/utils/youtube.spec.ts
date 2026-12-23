import { describe, expect, it } from 'vitest';
import { extractYouTubeStartSeconds, extractYouTubeVideoId } from './youtube';

describe('extractYouTubeVideoId', () => {
  it('extracts the id from a standard watch URL', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=lhAEvAOPsiU')).toBe('lhAEvAOPsiU');
  });

  it('extracts the id from a watch URL with extra query params', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=lhAEvAOPsiU&t=42s&feature=share')).toBe('lhAEvAOPsiU');
  });

  it('extracts the id from a youtu.be short link', () => {
    expect(extractYouTubeVideoId('https://youtu.be/lhAEvAOPsiU')).toBe('lhAEvAOPsiU');
  });

  it('extracts the id from a youtu.be short link with query params', () => {
    expect(extractYouTubeVideoId('https://youtu.be/lhAEvAOPsiU?si=abc123')).toBe('lhAEvAOPsiU');
  });

  it('extracts the id from a shorts URL', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/lhAEvAOPsiU')).toBe('lhAEvAOPsiU');
  });

  it('extracts the id from an already-embed URL', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/lhAEvAOPsiU?rel=0')).toBe('lhAEvAOPsiU');
  });

  it('handles the www.-less and m. host variants', () => {
    expect(extractYouTubeVideoId('https://youtube.com/watch?v=lhAEvAOPsiU')).toBe('lhAEvAOPsiU');
    expect(extractYouTubeVideoId('https://m.youtube.com/watch?v=lhAEvAOPsiU')).toBe('lhAEvAOPsiU');
  });

  it('returns null for an empty string', () => {
    expect(extractYouTubeVideoId('')).toBeNull();
  });

  it('returns null for a non-YouTube URL', () => {
    expect(extractYouTubeVideoId('https://example.com/watch?v=lhAEvAOPsiU')).toBeNull();
  });

  it('returns null for a malformed URL', () => {
    expect(extractYouTubeVideoId('not a url')).toBeNull();
  });
});

describe('extractYouTubeStartSeconds', () => {
  it.each([
    ['https://youtu.be/lhAEvAOPsiU?t=148', 148],
    ['https://www.youtube.com/watch?v=lhAEvAOPsiU&t=150s', 150],
    ['https://www.youtube.com/watch?t=150s&v=lhAEvAOPsiU', 150],
    ['https://youtu.be/lhAEvAOPsiU?si=abc123&t=148', 148],
    ['https://www.youtube.com/watch?v=lhAEvAOPsiU&t=1h2m3s', 3723],
    ['https://www.youtube.com/watch?v=lhAEvAOPsiU&t=2m', 120],
    ['https://www.youtube.com/embed/lhAEvAOPsiU?start=90', 90],
  ])('reads the timestamp from %s', (url, expected) => {
    expect(extractYouTubeStartSeconds(url)).toBe(expected);
  });

  it.each([
    'https://youtu.be/lhAEvAOPsiU',
    'https://youtu.be/lhAEvAOPsiU?t=',
    'https://youtu.be/lhAEvAOPsiU?t=abc',
    'https://youtu.be/lhAEvAOPsiU?t=-5',
    'not a url',
    '',
  ])('returns 0 when there is no valid timestamp in "%s"', (url) => {
    expect(extractYouTubeStartSeconds(url)).toBe(0);
  });
});
