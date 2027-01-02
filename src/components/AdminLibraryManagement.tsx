import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  LIBRARY_RESOURCE_SAFE_COLUMNS,
  fetchAdminLibraryLinks,
  parseLibraryCsvText,
  validateExternalResourceUrl,
  type LibraryContributorSubmission,
  type LibraryResource,
} from '../lib/digitalLibrary';

export function AdminLibraryManagement({ onMessage }: { onMessage: (msg: string) => void }) {
  const [activeTab, setActiveTab] = useState<'roster' | 'add' | 'csv' | 'submissions'>('roster');
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [submissions, setSubmissions] = useState<LibraryContributorSubmission[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [streamFilter, setStreamFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // New Resource Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [streamSlug, setStreamSlug] = useState('pharmacy');
  const [courseSlug, setCourseSlug] = useState('bpharm');
  const [branchSlug, setBranchSlug] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [semester, setSemester] = useState(1);
  const [resourceType, setResourceType] = useState('handwritten_notes');
  const [hostingProvider, setHostingProvider] = useState<'google_drive' | 'supabase_storage' | 'external_link'>('google_drive');
  const [fileUrl, setFileUrl] = useState('');
  const [storagePath, setStoragePath] = useState('');
  const [adminLinks, setAdminLinks] = useState<Record<string, { file_url: string; storage_path: string | null; hosting_provider: string }>>({});
  const [isPremium, setIsPremium] = useState(false);
  const [priceInr, setPriceInr] = useState(0);
  const [authorName, setAuthorName] = useState('ECHO SCRIBE Academic Team');
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Link Test Modal / State
  const [testedUrlStatus, setTestedUrlStatus] = useState<{ isValid?: boolean; embedUrl?: string; error?: string } | null>(null);

  // CSV Import State
  const [csvText, setCsvText] = useState('');
  const [parsedCsvItems, setParsedCsvItems] = useState<Array<Partial<LibraryResource>>>([]);

  const loadLibraryData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    try {
      const [resResult, subResult, linksMap] = await Promise.all([
        supabase.from('library_resources').select(LIBRARY_RESOURCE_SAFE_COLUMNS).order('created_at', { ascending: false }).limit(300),
        supabase.from('library_contributor_submissions').select('*').order('created_at', { ascending: false }).limit(100),
        fetchAdminLibraryLinks(),
      ]);

      if (resResult.error) setError(`Resources error: ${resResult.error.message}`);
      setResources((resResult.data ?? []) as unknown as LibraryResource[]);
      setSubmissions(subResult.data ?? []);
      setAdminLinks(linksMap);
    } catch (e: any) {
      setError(`Failed to load digital library: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadLibraryData(); }, [loadLibraryData]);

  const filteredResources = useMemo(() => {
    return resources.filter(r => {
      if (streamFilter !== 'all' && r.stream_slug !== streamFilter) return false;
      if (providerFilter !== 'all' && r.hosting_provider !== providerFilter) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return [r.title, r.subject_name, r.author_name, r.course_slug]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q));
    });
  }, [resources, search, streamFilter, providerFilter]);

  const handleTestLink = (url: string) => {
    const res = validateExternalResourceUrl(url);
    setTestedUrlStatus(res);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!supabase || !e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setUploadingPdf(true);
    try {
      const path = `library/${Date.now()}-${file.name.replaceAll(/[^a-zA-Z0-9.-]/g, '_')}`;
      const { data, error: err } = await supabase.storage.from('order-references').upload(path, file);
      if (err) {
        onMessage(`Upload failed: ${err.message}`);
      } else if (data) {
        setStoragePath(data.path);
        setFileUrl(`storage://${data.path}`);
        setHostingProvider('supabase_storage');
        onMessage('PDF file uploaded successfully to private storage.');
      }
    } catch (err: any) {
      onMessage(`File upload error: ${err.message}`);
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleCreateResource = async () => {
    if (!supabase) return;
    if (!title.trim() || !subjectName.trim() || !fileUrl.trim()) {
      onMessage('Resource title, subject name, and file URL are required.');
      return;
    }

    setBusyId('create');
    const payload = {
      title: title.trim(),
      description: description.trim() || null,
      stream_slug: streamSlug,
      course_slug: courseSlug,
      branch_slug: branchSlug.trim() || null,
      subject_name: subjectName.trim(),
      semester,
      resource_type: resourceType,
      hosting_provider: hostingProvider,
      file_url: fileUrl.trim(),
      storage_path: hostingProvider === 'supabase_storage' && storagePath ? storagePath : null,
      is_premium: isPremium,
      price_paise: isPremium ? priceInr * 100 : 0,
      author_name: authorName.trim() || 'ECHO SCRIBE Academic Team',
      is_published: true,
    };

    const { error: insertErr } = await supabase.from('library_resources').insert(payload);
    setBusyId(null);

    if (insertErr) {
      onMessage(`Creation failed: ${insertErr.message}`);
    } else {
      onMessage('New academic resource published to Digital Library!');
      setTitle('');
      setDescription('');
      setSubjectName('');
      setFileUrl('');
      setStoragePath('');
      setActiveTab('roster');
      void loadLibraryData();
    }
  };

  const togglePublishState = async (resId: string, current: boolean) => {
    if (!supabase) return;
    setBusyId(resId);
    const { error: err } = await supabase
      .from('library_resources')
      .update({ is_published: !current, updated_at: new Date().toISOString() })
      .eq('id', resId);

    setBusyId(null);
    if (err) {
      onMessage(`Update failed: ${err.message}`);
    } else {
      onMessage(`Resource ${!current ? 'published' : 'unpublished'}.`);
      void loadLibraryData();
    }
  };

  const handleParseCsv = () => {
    const items = parseLibraryCsvText(csvText);
    setParsedCsvItems(items);
    if (items.length === 0) {
      onMessage('No valid CSV rows parsed. Check CSV header columns.');
    } else {
      onMessage(`Parsed ${items.length} resource rows from CSV.`);
    }
  };

  const handleExecuteBulkCsvImport = async () => {
    if (!supabase || parsedCsvItems.length === 0) return;
    setBusyId('csv');
    const { error: err } = await supabase.from('library_resources').insert(parsedCsvItems);
    setBusyId(null);

    if (err) {
      onMessage(`Bulk import failed: ${err.message}`);
    } else {
      onMessage(`Successfully bulk imported ${parsedCsvItems.length} resources!`);
      setCsvText('');
      setParsedCsvItems([]);
      setActiveTab('roster');
      void loadLibraryData();
    }
  };

  const handleReviewSubmission = async (subId: string, approve: boolean, reason?: string) => {
    if (!supabase) return;
    setBusyId(subId);
    const sub = submissions.find(s => s.id === subId);

    if (approve && sub) {
      const pricePaise = Math.max(0, Math.round(Number(sub.suggested_price_paise || 0)));
      const { error: resInsertErr } = await supabase.from('library_resources').insert({
        title: sub.title,
        description: sub.description,
        stream_slug: sub.stream_slug,
        course_slug: sub.course_slug,
        branch_slug: sub.branch_slug,
        subject_name: sub.subject_name,
        semester: sub.semester,
        file_url: sub.file_url,
        hosting_provider: validateExternalResourceUrl(sub.file_url).provider,
        author_name: sub.author_name,
        is_premium: pricePaise > 0,
        price_paise: pricePaise,
        created_by: sub.user_id,
        is_published: true,
      });
      if (resInsertErr) {
        setBusyId(null);
        onMessage(`Publish failed — submission NOT marked approved: ${resInsertErr.message}`);
        return;
      }
    }

    const { error: err } = await supabase
      .from('library_contributor_submissions')
      .update({
        status: approve ? 'approved' : 'rejected',
        rejection_reason: reason || null,
      })
      .eq('id', subId);

    setBusyId(null);
    if (err) {
      onMessage(`Review update failed: ${err.message}`);
    } else {
      onMessage(`Contributor submission ${approve ? 'approved & published' : 'rejected'}.`);
      void loadLibraryData();
    }
  };

  return (
    <section className="dashboard-list">
      <div className="admin-section-heading">
        <div>
          <span className="eyebrow">ACADEMIC CONTENT MANAGEMENT</span>
          <h2>Digital Library Admin Control</h2>
        </div>
        <button className="subtle-button" type="button" onClick={() => void loadLibraryData()} disabled={loading}>
          <RefreshCw size={15} /> Refresh Library
        </button>
      </div>

      <nav className="finance-tabs" aria-label="Digital Library Management Sections">
        <button type="button" className={activeTab === 'roster' ? 'active' : ''} onClick={() => setActiveTab('roster')}>
          Resources Catalog ({resources.length})
        </button>
        <button type="button" className={activeTab === 'add' ? 'active' : ''} onClick={() => setActiveTab('add')}>
          <Plus size={15} /> Add Single Resource
        </button>
        <button type="button" className={activeTab === 'csv' ? 'active' : ''} onClick={() => setActiveTab('csv')}>
          <FileSpreadsheet size={15} /> Bulk CSV Import
        </button>
        <button type="button" className={activeTab === 'submissions' ? 'active' : ''} onClick={() => setActiveTab('submissions')}>
          Submissions ({submissions.filter(s => s.status === 'pending').length})
        </button>
      </nav>

      {error && <div className="inline-message" role="alert">{error}</div>}

      {/* 1. RESOURCES ROSTER */}
      {activeTab === 'roster' && (
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="input-field"
              placeholder="Search resource title, subject or author..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ maxWidth: '320px' }}
            />
            <select
              className="input-field"
              value={streamFilter}
              onChange={e => setStreamFilter(e.target.value)}
              style={{ maxWidth: '180px' }}
            >
              <option value="all">All Streams</option>
              <option value="pharmacy">Pharmacy</option>
              <option value="engineering">Engineering</option>
              <option value="medical">Medical</option>
              <option value="management">Commerce &amp; Mgmt</option>
              <option value="law">Law</option>
              <option value="competitive">Competitive Exams</option>
            </select>
            <select
              className="input-field"
              value={providerFilter}
              onChange={e => setProviderFilter(e.target.value)}
              style={{ maxWidth: '180px' }}
            >
              <option value="all">All Providers</option>
              <option value="google_drive">Google Drive</option>
              <option value="supabase_storage">Supabase Storage</option>
              <option value="external_link">External Link</option>
            </select>
          </div>

          {filteredResources.length === 0 ? (
            <p className="finance-empty">No resources matched your search filters.</p>
          ) : (
            filteredResources.map(res => (
              <article className="activity-row" key={res.id} style={{ flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <div style={{ flex: '1 1 300px' }}>
                  <b>{res.title}</b>
                  <small>
                    {res.stream_slug.toUpperCase()} &middot; {res.course_slug.toUpperCase()} &middot; Sem {res.semester} &middot; {res.subject_name}
                  </small>
                  <small>
                    Provider: <span style={{ color: '#B6F20D' }}>{res.hosting_provider}</span> &middot; Author: {res.author_name}
                  </small>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="subtle-button"
                    onClick={() => {
                      const entry = adminLinks[res.id];
                      const link = entry?.file_url || '';
                      if (!link) {
                        onMessage('Link unavailable from server check. Refresh library to retry.');
                        return;
                      }
                      if (link.startsWith('storage://') || entry?.hosting_provider === 'supabase_storage') {
                        onMessage(`Private storage object verified: ${entry?.storage_path || link}. Open from resource page for a signed URL.`);
                        return;
                      }
                      handleTestLink(link);
                    }}
                  >
                    Test Link
                  </button>
                  <button
                    type="button"
                    className="button button-small"
                    disabled={busyId === res.id}
                    onClick={() => void togglePublishState(res.id, res.is_published)}
                  >
                    {res.is_published ? 'Unpublish' : 'Publish'}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* 2. ADD SINGLE RESOURCE FORM */}
      {activeTab === 'add' && (
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '680px' }}>
          <div className="field">
            <label>Resource Title *</label>
            <input
              type="text"
              className="input-field"
              placeholder="e.g. Pharmaceutics-I Unit 2 Handwritten Notes"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <div className="field">
              <label>Stream *</label>
              <select className="input-field" value={streamSlug} onChange={e => setStreamSlug(e.target.value)}>
                <option value="pharmacy">Pharmacy</option>
                <option value="engineering">Engineering</option>
                <option value="medical">Medical &amp; Health</option>
                <option value="management">Commerce &amp; Mgmt</option>
                <option value="law">Law</option>
                <option value="competitive">Competitive Exams</option>
              </select>
            </div>
            <div className="field">
              <label>Course *</label>
              <input
                type="text"
                className="input-field"
                placeholder="bpharm, btech, mbbs, bba"
                value={courseSlug}
                onChange={e => setCourseSlug(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Branch Slug (Optional)</label>
              <input
                type="text"
                className="input-field"
                placeholder="cs, it, extc, mech"
                value={branchSlug}
                onChange={e => setBranchSlug(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Semester / Year *</label>
              <input
                type="number"
                min="1"
                max="10"
                className="input-field"
                value={semester}
                onChange={e => setSemester(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Resource Type</label>
              <select className="input-field" value={resourceType} onChange={e => setResourceType(e.target.value)}>
                <option value="handwritten_notes">Handwritten Notes</option>
                <option value="typed_notes">Typed Notes</option>
                <option value="pyq">Previous Year Questions (PYQ)</option>
                <option value="lab_record">Lab Manual / Record</option>
                <option value="mcq_bank">MCQ Bank</option>
                <option value="revision_notes">Revision Notes</option>
              </select>
            </div>
            <div className="field">
              <label>Author / Contributor Name</label>
              <input
                type="text"
                className="input-field"
                value={authorName}
                onChange={e => setAuthorName(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Subject Name *</label>
            <input
              type="text"
              className="input-field"
              placeholder="e.g. Organic Chemistry / Data Structures"
              value={subjectName}
              onChange={e => setSubjectName(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isPremium}
                onChange={e => setIsPremium(e.target.checked)}
              />
              <span>Is Premium Material?</span>
            </label>
            {isPremium && (
              <div className="field" style={{ maxWidth: '160px' }}>
                <input
                  type="number"
                  min="0"
                  className="input-field"
                  placeholder="Price in INR"
                  value={priceInr}
                  onChange={e => setPriceInr(Number(e.target.value))}
                />
              </div>
            )}
          </div>

          <div className="field">
            <label>Hosting Provider &amp; File Link *</label>
            <div style={{ display: 'flex', gap: '10px', margin: '6px 0' }}>
              <button
                type="button"
                className={hostingProvider === 'google_drive' ? 'button button-small' : 'subtle-button'}
                onClick={() => setHostingProvider('google_drive')}
              >
                Google Drive
              </button>
              <button
                type="button"
                className={hostingProvider === 'supabase_storage' ? 'button button-small' : 'subtle-button'}
                onClick={() => setHostingProvider('supabase_storage')}
              >
                Supabase PDF Upload
              </button>
              <button
                type="button"
                className={hostingProvider === 'external_link' ? 'button button-small' : 'subtle-button'}
                onClick={() => setHostingProvider('external_link')}
              >
                External Link
              </button>
            </div>

            {hostingProvider === 'supabase_storage' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input type="file" accept=".pdf" onChange={e => void handleFileUpload(e)} disabled={uploadingPdf} />
                {uploadingPdf && <span>Uploading PDF to private storage…</span>}
                {fileUrl && <small style={{ color: '#B6F20D' }}>File uploaded: {fileUrl}</small>}
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="url"
                  className="input-field"
                  placeholder="https://drive.google.com/file/d/... or https://..."
                  value={fileUrl}
                  onChange={e => setFileUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="subtle-button"
                  onClick={() => handleTestLink(fileUrl)}
                >
                  Test
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="button"
            disabled={busyId === 'create'}
            onClick={() => void handleCreateResource()}
          >
            {busyId === 'create' ? 'Publishing…' : 'Publish Resource'}
          </button>
        </div>
      )}

      {/* 3. BULK CSV IMPORT */}
      {activeTab === 'csv' && (
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p style={{ fontSize: '13px', color: '#92978F' }}>
            Paste CSV rows with headers: <code>title, stream_slug, course_slug, subject_name, semester, file_url, resource_type</code>
          </p>
          <textarea
            className="input-field"
            rows={8}
            placeholder={`title,stream_slug,course_slug,subject_name,semester,file_url\nPharmaceutics Notes,pharmacy,bpharm,Pharmaceutics,1,https://drive.google.com/file/d/sample/view`}
            value={csvText}
            onChange={e => setCsvText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: '12px' }}>
            <button type="button" className="subtle-button" onClick={handleParseCsv}>
              Parse &amp; Dry Run
            </button>
            {parsedCsvItems.length > 0 && (
              <button
                type="button"
                className="button"
                disabled={busyId === 'csv'}
                onClick={() => void handleExecuteBulkCsvImport()}
              >
                {busyId === 'csv' ? 'Importing…' : `Import ${parsedCsvItems.length} Resources`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4. CONTRIBUTOR SUBMISSIONS */}
      {activeTab === 'submissions' && (
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {submissions.length === 0 ? (
            <p className="finance-empty">No contributor submissions found.</p>
          ) : (
            submissions.map(sub => (
              <article className="activity-row" key={sub.id}>
                <div>
                  <b>{sub.title} · By {sub.author_name}</b>
                  <small>{sub.stream_slug.toUpperCase()} · {sub.subject_name} · Sem {sub.semester}</small>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {sub.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        className="button button-small"
                        disabled={busyId === sub.id}
                        onClick={() => void handleReviewSubmission(sub.id, true)}
                      >
                        Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        className="subtle-button"
                        disabled={busyId === sub.id}
                        onClick={() => void handleReviewSubmission(sub.id, false, 'Incomplete details')}
                      >
                        Reject
                      </button>
                    </>
                  ) : (
                    <span className="pill">{sub.status.toUpperCase()}</span>
                  )}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* TESTED URL MODAL / PREVIEW */}
      {testedUrlStatus && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 2000,
            padding: '20px',
          }}
        >
          <div
            style={{
              background: '#171817',
              border: '2px solid #343834',
              borderRadius: '16px',
              padding: '24px',
              maxWidth: '560px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <h3>External Link Health Tester</h3>
            <p style={{ fontSize: '13px', color: testedUrlStatus.isValid ? '#B6F20D' : '#FF6464' }}>
              {testedUrlStatus.isValid ? 'Valid HTTPS URL' : testedUrlStatus.error}
            </p>
            {testedUrlStatus.embedUrl && (
              <iframe
                src={testedUrlStatus.embedUrl}
                title="Link preview"
                style={{ width: '100%', height: '280px', border: '1px solid #343834', borderRadius: '8px' }}
              />
            )}
            <button type="button" className="subtle-button" onClick={() => setTestedUrlStatus(null)}>
              Close Tester
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
