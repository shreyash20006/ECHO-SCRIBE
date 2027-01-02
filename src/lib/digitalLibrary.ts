import { supabase } from './supabase';

export interface LibraryStream {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  icon_name: string;
  display_order: number;
  is_active: boolean;
}

export interface LibraryCourse {
  id: string;
  stream_id: string;
  slug: string;
  title: string;
  code: string | null;
  duration_years: number;
  has_branches: boolean;
  display_order: number;
  is_active: boolean;
}

export interface LibraryBranch {
  id: string;
  course_id: string;
  slug: string;
  title: string;
  code: string | null;
  display_order: number;
  is_active: boolean;
}

export const LIBRARY_RESOURCE_SAFE_COLUMNS = [
  'id',
  'title',
  'description',
  'stream_slug',
  'course_slug',
  'branch_slug',
  'university_name',
  'academic_year',
  'semester',
  'subject_name',
  'unit_name',
  'resource_type',
  'language',
  'author_name',
  'hosting_provider',
  'file_size_bytes',
  'is_premium',
  'price_paise',
  'thumbnail_url',
  'is_published',
  'download_count',
  'created_by',
  'created_at',
  'updated_at',
].join(',');

export interface LibraryResource {
  id: string;
  title: string;
  description: string | null;
  stream_slug: string;
  course_slug: string;
  branch_slug: string | null;
  university_name: string;
  academic_year: number;
  semester: number;
  subject_name: string;
  unit_name: string | null;
  resource_type: string;
  language: string;
  author_name: string;
  hosting_provider: 'google_drive' | 'supabase_storage' | 'external_link';
  file_url?: string;
  storage_path?: string | null;
  file_size_bytes: number;
  is_premium: boolean;
  price_paise: number;
  thumbnail_url: string | null;
  is_published: boolean;
  download_count: number;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LibraryResourceAccess {
  can_access: boolean;
  reason: string;
  requires_auth?: boolean;
  requires_purchase?: boolean;
  price_paise?: number;
  hosting_provider?: string;
  file_url?: string;
  embed_url?: string | null;
  expires_in?: number | null;
}

export interface LibraryContributorSubmission {
  id: string;
  user_id: string;
  title: string;
  stream_slug: string;
  course_slug: string;
  branch_slug: string | null;
  semester: number;
  subject_name: string;
  description: string | null;
  file_url: string;
  author_name: string;
  suggested_price_paise?: number;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  created_at: string;
}

/**
 * Validates Google Drive or HTTPS External URLs.
 */
export function validateExternalResourceUrl(url: string): { isValid: boolean; provider: 'google_drive' | 'external_link'; driveFileId?: string; embedUrl?: string; error?: string } {
  if (!url || !url.trim()) return { isValid: false, provider: 'external_link', error: 'URL is required.' };
  const cleanUrl = url.trim();

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'https:') {
      return { isValid: false, provider: 'external_link', error: 'Only secure HTTPS links are allowed.' };
    }

    if (parsed.hostname.includes('drive.google.com') || parsed.hostname.includes('docs.google.com')) {
      let fileId = '';
      const matchPath = cleanUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (matchPath) {
        fileId = matchPath[1];
      } else {
        fileId = parsed.searchParams.get('id') || '';
      }

      if (fileId) {
        return {
          isValid: true,
          provider: 'google_drive',
          driveFileId: fileId,
          embedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
        };
      }
      return { isValid: true, provider: 'google_drive', embedUrl: cleanUrl };
    }

    return { isValid: true, provider: 'external_link' };
  } catch {
    return { isValid: false, provider: 'external_link', error: 'Invalid URL format.' };
  }
}

/**
 * Fetch all active Library Streams.
 */
export async function fetchLibraryStreams(): Promise<LibraryStream[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('library_streams')
    .select('*')
    .eq('is_active', true)
    .order('display_order', { ascending: true });

  if (error) {
    console.error('Error fetching library streams:', error);
    return [];
  }
  return data ?? [];
}

/**
 * Fetch Library Courses by Stream Slug.
 */
export async function fetchLibraryCourses(streamSlug?: string): Promise<LibraryCourse[]> {
  if (!supabase) return [];
  let query = supabase.from('library_courses').select('*, library_streams!inner(slug)').eq('is_active', true);
  if (streamSlug) {
    query = query.eq('library_streams.slug', streamSlug);
  }

  const { data, error } = await query.order('display_order', { ascending: true });
  if (error) {
    console.error('Error fetching library courses:', error);
    return [];
  }
  return data ?? [];
}

/**
 * Fetch Library Resources with Filter Parameters.
 */
export async function fetchLibraryResources(filters: {
  streamSlug?: string;
  courseSlug?: string;
  branchSlug?: string;
  semester?: number;
  subject?: string;
  resourceType?: string;
  isPremium?: boolean;
  searchQuery?: string;
  sortBy?: 'latest' | 'popularity' | 'title';
}): Promise<LibraryResource[]> {
  if (!supabase) return [];
  let query = supabase
    .from('library_resources')
    .select(LIBRARY_RESOURCE_SAFE_COLUMNS)
    .eq('is_published', true);

  if (filters.streamSlug) query = query.eq('stream_slug', filters.streamSlug);
  if (filters.courseSlug) query = query.eq('course_slug', filters.courseSlug);
  if (filters.branchSlug) query = query.eq('branch_slug', filters.branchSlug);
  if (filters.semester) query = query.eq('semester', filters.semester);
  if (filters.resourceType) query = query.eq('resource_type', filters.resourceType);
  if (filters.isPremium !== undefined) query = query.eq('is_premium', filters.isPremium);

  if (filters.subject) {
    query = query.ilike('subject_name', `%${filters.subject}%`);
  }

  if (filters.searchQuery) {
    const q = filters.searchQuery.trim();
    query = query.or(`title.ilike.%${q}%,subject_name.ilike.%${q}%,description.ilike.%${q}%`);
  }

  if (filters.sortBy === 'popularity') {
    query = query.order('download_count', { ascending: false });
  } else if (filters.sortBy === 'title') {
    query = query.order('title', { ascending: true });
  } else {
    query = query.order('created_at', { ascending: false });
  }

  const { data, error } = await query.limit(200);
  if (error) {
    console.error('Error fetching library resources:', error);
    return [];
  }
  return (data ?? []) as unknown as LibraryResource[];
}

/**
 * Fetch a single resource metadata row by ID (never exposes file_url or storage_path).
 */
export async function fetchLibraryResourceById(id: string): Promise<LibraryResource | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('library_resources')
    .select(LIBRARY_RESOURCE_SAFE_COLUMNS)
    .eq('id', id)
    .single();

  if (error) return null;
  return data as unknown as LibraryResource;
}

/**
 * Requests server-authorized file access (short-lived signed URL for private library/
 * objects, or authorized external link only for free/purchased/uploader/admin).
 */
export async function requestLibraryResourceAccess(resourceId: string): Promise<LibraryResourceAccess> {
  if (!supabase) {
    return { can_access: false, reason: 'unavailable' };
  }
  const { data, error } = await supabase.functions.invoke('library-resource-access', {
    body: { action: 'get_access', resource_id: resourceId },
  });
  if (error) {
    const ctx = error && typeof error === 'object' && 'context' in error ? (error as { context?: unknown }).context : null;
    if (ctx instanceof Response) {
      const payload = (await ctx.clone().json().catch(() => null)) as LibraryResourceAccess | null;
      if (payload && typeof payload.can_access === 'boolean') return payload;
    }
    return { can_access: false, reason: 'error' };
  }
  return (data as LibraryResourceAccess) || { can_access: false, reason: 'error' };
}

/**
 * Admin-only: fetches file_url / storage_path via Edge Function so table-level
 * SELECT stays revoked from authenticated clients.
 */
export async function fetchAdminLibraryLinks(): Promise<Record<string, { file_url: string; storage_path: string | null; hosting_provider: string }>> {
  if (!supabase) return {};
  const { data, error } = await supabase.functions.invoke('library-resource-access', {
    body: { action: 'list_admin_links' },
  });
  if (error || !Array.isArray(data?.items)) return {};
  const map: Record<string, { file_url: string; storage_path: string | null; hosting_provider: string }> = {};
  for (const row of data.items) {
    if (row?.id) {
      map[String(row.id)] = {
        file_url: String(row.file_url || ''),
        storage_path: row.storage_path ? String(row.storage_path) : null,
        hosting_provider: String(row.hosting_provider || 'external_link'),
      };
    }
  }
  return map;
}

/**
 * Fetch user bookmarked resource IDs.
 */
export async function fetchUserBookmarks(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from('library_bookmarks')
    .select('resource_id')
    .eq('user_id', userId);

  if (error) return [];
  return (data ?? []).map(b => b.resource_id);
}

/**
 * Toggle bookmark state for a resource.
 */
export async function toggleResourceBookmark(userId: string, resourceId: string, isCurrentlyBookmarked: boolean): Promise<boolean> {
  if (!supabase || !userId) return isCurrentlyBookmarked;
  if (isCurrentlyBookmarked) {
    const { error } = await supabase
      .from('library_bookmarks')
      .delete()
      .match({ user_id: userId, resource_id: resourceId });
    return !error ? false : true;
  } else {
    const { error } = await supabase
      .from('library_bookmarks')
      .insert({ user_id: userId, resource_id: resourceId });
    return !error ? true : false;
  }
}

/**
 * Parse CSV text for Bulk Resource Import.
 */
export function parseLibraryCsvText(csvText: string): Array<Partial<LibraryResource>> {
  const lines = csvText.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replaceAll('"', ''));
  const results: Array<Partial<LibraryResource>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map(c => c.trim().replaceAll('"', ''));
    if (cols.length < headers.length) continue;

    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] || '';
    });

    if (row['title'] && row['file_url']) {
      const val = validateExternalResourceUrl(row['file_url']);
      results.push({
        title: row['title'],
        description: row['description'] || '',
        stream_slug: row['stream_slug'] || row['stream'] || 'engineering',
        course_slug: row['course_slug'] || row['course'] || 'btech',
        branch_slug: row['branch_slug'] || row['branch'] || null,
        subject_name: row['subject_name'] || row['subject'] || 'General Subject',
        semester: Number(row['semester'] || row['sem'] || 1),
        resource_type: row['resource_type'] || 'typed_notes',
        file_url: row['file_url'],
        hosting_provider: val.provider,
        is_premium: row['is_premium'] === 'true' || row['premium'] === 'yes',
        price_paise: Number(row['price'] || 0) * 100,
        author_name: row['author'] || 'ECHO SCRIBE Library Team',
        is_published: true,
      });
    }
  }

  return results;
}
