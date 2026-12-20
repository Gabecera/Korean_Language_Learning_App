import type { CourseFile } from '../lib/textbook';

// The textbook word list lives in the private folder, which is never in git. It's only read in a development
// build (`npx expo start`), to copy it into the phone's database once; a published app never contains it.
// Without the file the app builds and runs as usual, and this is null.
export function privateCourse(): CourseFile | null {
  if (__DEV__) {
    try {
      return require('../../private/courses/sogang-4.filled.json') as CourseFile;
    } catch {}
  }
  return null;
}
