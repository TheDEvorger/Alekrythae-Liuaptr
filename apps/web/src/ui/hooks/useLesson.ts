import { useSyncExternalStore } from 'react';
import type { LessonController } from '../../core/lesson/LessonController';
import type { LessonState } from '../../core/lesson/types';

/** Subscribe to a slice of lesson state. Selectors must return stable references. */
export function useLesson<T>(controller: LessonController, select: (s: LessonState) => T): T {
  return useSyncExternalStore(controller.store.subscribe, () => select(controller.store.get()));
}
