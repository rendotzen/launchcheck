# Notes Studio

A persistent React + Express note-taking workspace with search, tags, pinning, and JSON file storage on disk.

## Endpoints

- `GET /api/notes` — list saved notes (supports `?q=` search and `?tag=` filter)
- `POST /api/notes` — create a new note
