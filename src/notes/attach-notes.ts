import { Note, NoteResponseDto } from './note.entity';

export type WithNote<T> = T & { note: NoteResponseDto | null };

export function attachNotes<T extends object>(
  items: readonly T[],
  getSourceId: (item: T) => string,
  notesBySourceId: ReadonlyMap<string, Note>,
): WithNote<T>[] {
  return items.map((item) => {
    const note = notesBySourceId.get(getSourceId(item));
    return { ...item, note: note ? new NoteResponseDto(note) : null };
  });
}
