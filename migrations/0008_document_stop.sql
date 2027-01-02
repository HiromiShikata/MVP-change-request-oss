CREATE TABLE document_stops (document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, stopped_at TEXT NOT NULL);
