export type LibraryFilter = 'all' | 'notes' | 'pyq' | 'video';

export interface LibraryPrefs {
  semester: number;
  dailyGoalMinutes: number;
  completedAt: string;
}

const PREFS_KEY = 'echo_library_prefs_v1';

export function readLibraryPrefs(): LibraryPrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LibraryPrefs>;
    const semester = Number(parsed.semester);
    const dailyGoalMinutes = Number(parsed.dailyGoalMinutes);
    if (!Number.isInteger(semester) || semester < 1 || semester > 8) return null;
    if (!Number.isFinite(dailyGoalMinutes) || dailyGoalMinutes < 15 || dailyGoalMinutes > 180) return null;
    return {
      semester,
      dailyGoalMinutes,
      completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeLibraryPrefs(prefs: Omit<LibraryPrefs, 'completedAt'>): LibraryPrefs {
  const next: LibraryPrefs = { ...prefs, completedAt: new Date().toISOString() };
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  return next;
}

export function classifyLibraryResource(resourceType: string, fileUrl?: string | null): Exclude<LibraryFilter, 'all'> | 'other' {
  const type = resourceType.trim().toLowerCase();
  const url = (fileUrl || '').toLowerCase();
  if (type.includes('video') || type.includes('lecture') || url.includes('youtube.com') || url.includes('youtu.be')) {
    return 'video';
  }
  if (type === 'pyq' || type.includes('pyq') || type.includes('question')) return 'pyq';
  if (
    type.includes('note')
    || type === 'lab_record'
    || type === 'formula_sheet'
    || type === 'mcq_bank'
    || type === 'handwritten_notes'
    || type === 'typed_notes'
    || type === 'revision_notes'
  ) {
    return 'notes';
  }
  return 'other';
}

export function matchesLibraryFilter(resourceType: string, fileUrl: string | null | undefined, filter: LibraryFilter): boolean {
  if (filter === 'all') return true;
  return classifyLibraryResource(resourceType, fileUrl) === filter;
}
