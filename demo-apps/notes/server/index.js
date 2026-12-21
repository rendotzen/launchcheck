const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3200;
const APP_NAME = process.env.APP_NAME || 'Notes Studio';
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'notes.json');

const SEED_NOTES = [
  {
    id: 'note-welcome',
    title: 'Product launch checklist',
    content: 'Confirm production build output matches Express static path.\nReview API endpoints and environment variables before deploy.\nRun smoke checks against /healthz and /api/notes.',
    tags: ['launch', 'ops'],
    pinned: true,
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:15:00.000Z',
  },
  {
    id: 'note-architecture',
    title: 'API storage notes',
    content: 'Notes are persisted to server/data/notes.json so edits survive server restarts.\nEach note supports title, body, tags, and pinned state.',
    tags: ['backend', 'storage'],
    pinned: false,
    createdAt: '2026-12-20T10:30:00.000Z',
    updatedAt: '2026-12-20T10:30:00.000Z',
  },
  {
    id: 'note-demo',
    title: 'Meeting scratchpad',
    content: 'Keep the UI fast: instant client search, tag filtering, and word count in the editor footer.',
    tags: ['ideas'],
    pinned: false,
    createdAt: '2026-12-20T11:10:00.000Z',
    updatedAt: '2026-12-20T11:10:00.000Z',
  },
];

function loadNotes() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(SEED_NOTES, null, 2));
      return structuredClone(SEED_NOTES);
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : structuredClone(SEED_NOTES);
  } catch {
    return structuredClone(SEED_NOTES);
  }
}

function saveNotes(notes) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(notes, null, 2));
}

function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  return [...new Set(rawTags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))].slice(0, 8);
}

function sortNotes(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

let notes = loadNotes();

app.use(express.json({ limit: '256kb' }));

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok', service: APP_NAME, count: notes.length });
});

app.get('/api/notes', (req, res) => {
  const query = String(req.query.q || '').trim().toLowerCase();
  const tag = String(req.query.tag || '').trim().toLowerCase();
  const filtered = notes.filter((note) => {
    if (tag && !(note.tags || []).includes(tag)) return false;
    if (!query) return true;
    const haystack = `${note.title} ${note.content} ${(note.tags || []).join(' ')}`.toLowerCase();
    return haystack.includes(query);
  });
  res.json(sortNotes(filtered));
});

app.post('/api/notes', (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 140);
  const content = String(req.body?.content || '').trim().slice(0, 10000);
  if (!title && !content) {
    return res.status(400).json({ error: 'A note title or body is required.' });
  }
  const now = new Date().toISOString();
  const note = {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: title || 'Untitled note',
    content,
    tags: normalizeTags(req.body?.tags),
    pinned: Boolean(req.body?.pinned),
    createdAt: now,
    updatedAt: now,
  };
  notes = [note, ...notes];
  saveNotes(notes);
  return res.status(201).json(note);
});

app.put('/api/notes/:id', (req, res) => {
  const index = notes.findIndex((item) => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Note not found.' });
  const existing = notes[index];
  const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 140) : existing.title;
  const content = req.body?.content !== undefined ? String(req.body.content).slice(0, 10000) : existing.content;
  if (!title && !content.trim()) {
    return res.status(400).json({ error: 'Note cannot be completely empty.' });
  }
  const updated = {
    ...existing,
    title: title || 'Untitled note',
    content,
    tags: req.body?.tags !== undefined ? normalizeTags(req.body.tags) : existing.tags,
    pinned: req.body?.pinned !== undefined ? Boolean(req.body.pinned) : existing.pinned,
    updatedAt: new Date().toISOString(),
  };
  notes[index] = updated;
  saveNotes(notes);
  return res.json(updated);
});

app.patch('/api/notes/:id/pin', (req, res) => {
  const index = notes.findIndex((item) => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Note not found.' });
  notes[index] = {
    ...notes[index],
    pinned: !notes[index].pinned,
    updatedAt: new Date().toISOString(),
  };
  saveNotes(notes);
  return res.json(notes[index]);
});

app.delete('/api/notes/:id', (req, res) => {
  const index = notes.findIndex((item) => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Note not found.' });
  const [removed] = notes.splice(index, 1);
  saveNotes(notes);
  return res.json({ deleted: removed.id });
});

app.use(express.static(path.join(__dirname, '../dist')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../dist/index.html'));
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`${APP_NAME} listening on port ${PORT}`);
});
