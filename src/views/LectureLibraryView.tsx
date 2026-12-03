import React, { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  ExternalLink,
  FolderPlus,
  Loader2,
  PlaySquare,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Lecture, Playlist, Subject } from '../types';
import { apiFetch, formatDateShort, safeHref } from '../utils/api';
import { MarkdownView } from '../components/MarkdownView';

interface LectureLibraryViewProps {
  subjects: Subject[];
  onDataChanged: () => void;
}

export const LectureLibraryView: React.FC<LectureLibraryViewProps> = ({ subjects, onDataChanged }) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [activeLecture, setActiveLecture] = useState<Lecture | null>(null);

  // Add lecture form
  const [showAddLecture, setShowAddLecture] = useState(false);
  const [newSubjectId, setNewSubjectId] = useState(subjects[0]?.id || 'economics');
  const [newTopic, setNewTopic] = useState('');
  const [newPlaylistId, setNewPlaylistId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');

  // Add playlist form
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistSubj, setNewPlaylistSubj] = useState(subjects[0]?.id || 'economics');

  // Notes & AI summary
  const [lectureNotes, setLectureNotes] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    try {
      const qsSubj = selectedSubjectId ? `?subjectId=${encodeURIComponent(selectedSubjectId)}` : '';
      const qsLec = new URLSearchParams();
      if (selectedSubjectId) qsLec.set('subjectId', selectedSubjectId);
      if (selectedPlaylistId) qsLec.set('playlistId', selectedPlaylistId);
      const [pls, lecs] = await Promise.all([
        apiFetch<Playlist[]>(`/api/playlists${qsSubj}`),
        apiFetch<Lecture[]>(`/api/lectures${qsLec.toString() ? `?${qsLec.toString()}` : ''}`),
      ]);
      setPlaylists(pls);
      setLectures(lecs);
      if (lecs.length > 0 && (!activeLecture || !lecs.some((l) => l.id === activeLecture.id))) {
        setActiveLecture(lecs[0]);
        setLectureNotes(lecs[0].notes || '');
      } else if (lecs.length === 0) {
        setActiveLecture(null);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [selectedSubjectId, selectedPlaylistId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    setError('');
    try {
      await apiFetch('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({ subject_id: newPlaylistSubj, name: newPlaylistName.trim() }),
      });
      setNewPlaylistName('');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddLecture = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await apiFetch<Lecture>('/api/lectures', {
        method: 'POST',
        body: JSON.stringify({
          subject_id: newSubjectId,
          topic: newTopic.trim(),
          playlist_id: newPlaylistId || null,
          title: newTitle.trim(),
          youtube_url: newUrl.trim(),
          notes: '',
        }),
      });
      setNewTitle('');
      setNewUrl('');
      setNewTopic('');
      setShowAddLecture(false);
      await loadData();
      setActiveLecture(created);
      setLectureNotes('');
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveLectureNotes = async () => {
    if (!activeLecture) return;
    setSavingNotes(true);
    try {
      const updated = await apiFetch<Lecture>(`/api/lectures/${activeLecture.id}`, {
        method: 'PUT',
        body: JSON.stringify({ notes: lectureNotes }),
      });
      setActiveLecture(updated);
      setLectures((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setNotice('Lecture notes saved.');
      setTimeout(() => setNotice(''), 2000);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSummarizeLecture = async () => {
    if (!activeLecture) return;
    setSummarizing(true);
    setError('');
    try {
      const res = await apiFetch<{ ai_summary: string }>(`/api/lectures/${activeLecture.id}/summarize`, {
        method: 'POST',
        body: JSON.stringify({ notes: lectureNotes }),
      });
      setActiveLecture((prev) => (prev ? { ...prev, ai_summary: res.ai_summary } : prev));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSummarizing(false);
    }
  };

  const handleSaveSummaryToGlobalNotes = async () => {
    if (!activeLecture || !activeLecture.ai_summary) return;
    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: activeLecture.subject_id,
        topic: activeLecture.topic || 'Lecture Notes',
        category: 'Lecture Note',
        title: `Lecture Summary: ${activeLecture.title}`,
        content: activeLecture.ai_summary,
        source_ref: activeLecture.youtube_url,
      }),
    });
    setNotice('Lecture summary saved to Stored AI Notes.');
    setTimeout(() => setNotice(''), 2500);
    onDataChanged();
  };

  const handleDeleteLecture = async (id: string) => {
    await apiFetch(`/api/lectures/${id}`, { method: 'DELETE' });
    await loadData();
    onDataChanged();
  };

  const handleDeletePlaylist = async (id: string) => {
    await apiFetch(`/api/playlists/${id}`, { method: 'DELETE' });
    if (selectedPlaylistId === id) setSelectedPlaylistId('');
    await loadData();
  };

  const validExternalYt = safeHref(activeLecture?.youtube_url);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div>
          <h1 className="text-3xl font-semibold font-display text-slate-800 dark:text-slate-100">
            Lecture Library
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Organise YouTube lectures by subject, topic, and custom playlists, watch inline, and generate structured AI revision notes.
          </p>
        </div>

        <button
          onClick={() => setShowAddLecture((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add YouTube Lecture
        </button>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-800 dark:text-teal-300">
          {notice}
        </div>
      )}

      {showAddLecture && (
        <form
          onSubmit={handleAddLecture}
          className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
            <select
              value={newSubjectId}
              onChange={(e) => setNewSubjectId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Playlist (Optional)</label>
            <select
              value={newPlaylistId}
              onChange={(e) => setNewPlaylistId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            >
              <option value="">No Playlist</option>
              {playlists
                .filter((p) => p.subject_id === newSubjectId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Lecture Title</label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Aggregate Demand Shifts"
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">YouTube URL</label>
            <input
              type="url"
              required
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="Topic"
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 shrink-0"
            >
              Save
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Playlists & Lecture Queue */}
        <div className="lg:col-span-4 space-y-5">
          <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Filter & Playlists</h3>
            </div>
            <select
              value={selectedSubjectId}
              onChange={(e) => {
                setSelectedSubjectId(e.target.value);
                setSelectedPlaylistId('');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>

            <div className="space-y-1">
              <button
                onClick={() => setSelectedPlaylistId('')}
                className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors ${
                  selectedPlaylistId === ''
                    ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/75 dark:hover:bg-slate-800/40'
                }`}
              >
                All Saved Lectures
              </button>
              {playlists.map((pl) => (
                <div key={pl.id} className="flex items-center justify-between gap-1">
                  <button
                    onClick={() => setSelectedPlaylistId(pl.id)}
                    className={`flex-1 text-left px-3 py-1.5 text-xs rounded-md truncate transition-colors ${
                      selectedPlaylistId === pl.id
                        ? 'bg-slate-100 dark:bg-slate-800 font-medium text-slate-800 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/75 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {pl.name}
                  </button>
                  <button
                    onClick={() => handleDeletePlaylist(pl.id)}
                    className="p-1 text-slate-400 hover:text-red-600"
                    title="Delete playlist"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleCreatePlaylist} className="pt-2 border-t border-slate-200/65 dark:border-slate-800 space-y-2">
              <div className="flex gap-1.5">
                <select
                  value={newPlaylistSubj}
                  onChange={(e) => setNewPlaylistSubj(e.target.value)}
                  className="px-2 py-1.5 text-[11px] rounded-md bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="New playlist name…"
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                />
                <button
                  type="submit"
                  aria-label="Create playlist"
                  className="p-1.5 rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>

          <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Lectures ({lectures.length})
            </h3>
            {lectures.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No lectures saved in this view yet. Add a YouTube link above to start.
              </p>
            ) : (
              <div className="space-y-2 max-h-[45vh] overflow-y-auto">
                {lectures.map((lec) => {
                  const subj = subjects.find((s) => s.id === lec.subject_id);
                  return (
                    <div
                      key={lec.id}
                      className={`p-3 rounded-lg border transition-colors ${
                        activeLecture?.id === lec.id
                          ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                          : 'border-slate-200/80/70 dark:border-slate-800 hover:bg-slate-100/75 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          onClick={() => {
                            setActiveLecture(lec);
                            setLectureNotes(lec.notes || '');
                          }}
                          className="text-left flex-1 min-w-0"
                        >
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">
                            {lec.title}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                            <span>{subj?.code}</span>
                            {lec.topic && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{lec.topic}</span>
                              </>
                            )}
                          </div>
                        </button>
                        <button
                          onClick={() => handleDeleteLecture(lec.id)}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Embedded Player & AI Summary */}
        <div className="lg:col-span-8 space-y-5">
          {!activeLecture ? (
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-12 text-center space-y-3">
              <PlaySquare className="w-9 h-9 mx-auto text-slate-400" />
              <h3 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
                Select or Add a Lecture
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Watch embedded YouTube lectures without leaving your study studio, jot down live timestamps or transcript notes, and let Gemini distil Cambridge AS Level revision summaries.
              </p>
            </div>
          ) : (
            <div className="bg-[#F9FBFD] dark:bg-[#131B24] border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
              <div className="aspect-video bg-black">
                <iframe
                  title={activeLecture.title}
                  src={`https://www.youtube-nocookie.com/embed/${activeLecture.youtube_id}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>

              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">
                      {activeLecture.title}
                    </h2>
                    <div className="text-xs text-slate-500 flex items-center gap-2 mt-1">
                      <span>{subjects.find((s) => s.id === activeLecture.subject_id)?.name}</span>
                      {activeLecture.topic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeLecture.topic}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Added {formatDateShort(activeLecture.created_at)}</span>
                    </div>
                  </div>
                  {validExternalYt && (
                    <a
                      href={validExternalYt}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline shrink-0"
                    >
                      Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {/* Notes / Transcript input for AI summary */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Your Lecture Notes or Key Excerpts
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleSaveLectureNotes}
                        disabled={savingNotes}
                        className="px-3 py-1 text-xs font-medium rounded-md border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100/75 dark:hover:bg-slate-800"
                      >
                        {savingNotes ? 'Saving…' : 'Save Notes'}
                      </button>
                      <button
                        onClick={handleSummarizeLecture}
                        disabled={summarizing}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        Generate AI Summary
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={lectureNotes}
                    onChange={(e) => setLectureNotes(e.target.value)}
                    placeholder="Take live notes while watching, or paste key lecture points/transcript excerpts to enhance the AI summary…"
                    className="w-full p-3 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 focus:outline-none"
                  />
                </div>

                {activeLecture.ai_summary && (
                  <div className="p-5 rounded-xl bg-slate-100/75 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        AI Revision Notes
                      </h3>
                      <button
                        onClick={handleSaveSummaryToGlobalNotes}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Save to Stored AI Notes
                      </button>
                    </div>
                    <MarkdownView content={activeLecture.ai_summary} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
