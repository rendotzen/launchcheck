import { useEffect, useMemo, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL ?? '';

function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function parseTagInput(raw) {
  return [...new Set(raw.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean))];
}

export default function App() {
  const [notes, setNotes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function loadNotes(preferId) {
    try {
      const response = await fetch(API_URL + '/api/notes');
      if (!response.ok) throw new Error('Could not load notes');
      const data = await response.json();
      setNotes(data);
      setError('');
      const targetId = preferId ?? selectedId;
      const match = data.find((item) => item.id === targetId) ?? data[0] ?? null;
      if (match) {
        selectNote(match);
      } else {
        setSelectedId(null);
        setTitle('');
        setContent('');
        setTagInput('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function selectNote(note) {
    setSelectedId(note.id);
    setTitle(note.title || '');
    setContent(note.content || '');
    setTagInput((note.tags || []).join(', '));
    setStatus('');
    setError('');
  }

  useEffect(() => { loadNotes(); }, []);

  const allTags = useMemo(() => {
    const counts = new Map();
    for (const note of notes) {
      for (const tag of note.tags || []) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [notes]);

  const visibleNotes = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return notes.filter((note) => {
      if (activeTag && !(note.tags || []).includes(activeTag)) return false;
      if (!needle) return true;
      return `${note.title} ${note.content} ${(note.tags || []).join(' ')}`.toLowerCase().includes(needle);
    });
  }, [notes, search, activeTag]);

  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  );

  const isDirty = selectedNote
    ? title !== (selectedNote.title || '') ||
      content !== (selectedNote.content || '') ||
      tagInput !== (selectedNote.tags || []).join(', ')
    : Boolean(title.trim() || content.trim() || tagInput.trim());

  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;

  async function handleCreateNew() {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(API_URL + '/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Untitled note',
          content: '',
          tags: activeTag ? [activeTag] : [],
        }),
      });
      const created = await response.json();
      if (!response.ok) throw new Error(created.error || 'Could not create note');
      await loadNotes(created.id);
      setStatus('Created new note');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!title.trim() && !content.trim()) {
      setError('Add a title or some note text before saving.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        title: title.trim() || 'Untitled note',
        content,
        tags: parseTagInput(tagInput),
      };
      const response = selectedNote
        ? await fetch(`${API_URL}/api/notes/${encodeURIComponent(selectedNote.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(API_URL + '/api/notes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.error || 'Could not save note');
      await loadNotes(saved.id);
      setStatus('Saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePin(note) {
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/notes/${encodeURIComponent(note.id)}/pin`, {
        method: 'PATCH',
      });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated.error || 'Could not update pin');
      await loadNotes(updated.id);
      setStatus(updated.pinned ? 'Pinned to top' : 'Unpinned');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(note) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/notes/${encodeURIComponent(note.id)}`, {
        method: 'DELETE',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not delete note');
      const remaining = notes.filter((item) => item.id !== note.id);
      await loadNotes(remaining[0]?.id ?? null);
      setStatus('Note deleted');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="workspace">
      <aside className="sidebar" aria-label="Notes list">
        <header className="sidebar-head">
          <div>
            <p className="eyebrow">Notes Studio</p>
            <h1>Your notes</h1>
          </div>
          <button type="button" className="btn-primary" onClick={handleCreateNew} disabled={saving}>
            + New
          </button>
        </header>

        <input
          type="search"
          className="search-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search title, body, or tag..."
          aria-label="Search notes"
        />

        {allTags.length > 0 && (
          <div className="tag-bar" aria-label="Filter by tag">
            <button
              type="button"
              className={`tag-chip ${activeTag === '' ? 'is-active' : ''}`}
              onClick={() => setActiveTag('')}
            >
              All ({notes.length})
            </button>
            {allTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                className={`tag-chip ${activeTag === tag ? 'is-active' : ''}`}
                onClick={() => setActiveTag(activeTag === tag ? '' : tag)}
              >
                #{tag} ({count})
              </button>
            ))}
          </div>
        )}

        <ul className="note-list">
          {loading ? (
            <li className="empty-state">Loading notes…</li>
          ) : visibleNotes.length === 0 ? (
            <li className="empty-state">No matching notes.</li>
          ) : (
            visibleNotes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  className={`note-card ${selectedId === note.id ? 'is-selected' : ''}`}
                  onClick={() => selectNote(note)}
                >
                  <div className="note-card-top">
                    <strong>{note.title || 'Untitled note'}</strong>
                    {note.pinned && <span className="pin-badge">Pinned</span>}
                  </div>
                  <p>{note.content ? note.content.slice(0, 84) : 'Empty note…'}</p>
                  <div className="note-card-meta">
                    <span>{(note.tags || []).slice(0, 2).map((t) => `#${t}`).join(' ')}</span>
                    <time>{formatDate(note.updatedAt)}</time>
                  </div>
                </button>
              </li>
            ))
          )}
        </ul>
      </aside>

      <main className="editor-pane">
        <form className="editor-form" onSubmit={handleSave}>
          <div className="editor-toolbar">
            <div className="editor-status">
              {status ? <span className="status-ok">{status}</span> : isDirty ? <span className="status-dirty">Unsaved changes</span> : <span>Up to date</span>}
              {selectedNote?.updatedAt && <small> · Updated {formatDate(selectedNote.updatedAt)}</small>}
            </div>
            <div className="editor-actions">
              {selectedNote && (
                <>
                  <button type="button" className="btn-secondary" onClick={() => handleTogglePin(selectedNote)} disabled={saving}>
                    {selectedNote.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button type="button" className="btn-danger" onClick={() => handleDelete(selectedNote)} disabled={saving}>
                    Delete
                  </button>
                </>
              )}
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save note'}
              </button>
            </div>
          </div>

          {error && <p className="error-banner" role="alert">{error}</p>}

          <input
            className="title-input"
            value={title}
            onChange={(event) => { setTitle(event.target.value); setStatus(''); }}
            placeholder="Note title"
            aria-label="Note title"
          />

          <input
            className="tags-input"
            value={tagInput}
            onChange={(event) => { setTagInput(event.target.value); setStatus(''); }}
            placeholder="Tags (comma-separated, e.g. work, launch)"
            aria-label="Note tags"
          />

          <textarea
            className="body-input"
            value={content}
            onChange={(event) => { setContent(event.target.value); setStatus(''); }}
            placeholder="Write your note here…"
            aria-label="Note body"
          />

          <footer className="editor-footer">
            <span>{wordCount} {wordCount === 1 ? 'word' : 'words'} · {content.length} chars</span>
            <span>Stored on disk in server/data/notes.json</span>
          </footer>
        </form>
      </main>
    </div>
  );
}
