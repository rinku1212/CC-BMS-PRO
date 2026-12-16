-- COLOUR CAT BMS PRO — Technical Knowledge Library & AI Building Doctor Schema
-- Additive Migration 0005 (SQLite & Cloudflare D1 parity)

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  title_bn TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Surface Preparation & Wall Finishing',
  document_type TEXT NOT NULL DEFAULT 'Technical Guide',
  language TEXT NOT NULL DEFAULT 'Bengali / English',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'indexed', 'published', 'archived')),
  source_file_name TEXT NOT NULL DEFAULT '',
  source_sha256 TEXT NOT NULL DEFAULT '',
  page_count INTEGER NOT NULL DEFAULT 0,
  extracted_pages_count INTEGER NOT NULL DEFAULT 0,
  failed_pages_count INTEGER NOT NULL DEFAULT 0,
  extraction_log_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_protected INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kdocs_status_cat ON knowledge_documents(status, category);
CREATE INDEX IF NOT EXISTS idx_kdocs_sha256 ON knowledge_documents(source_sha256);

CREATE TABLE IF NOT EXISTS knowledge_pages (
  id TEXT PRIMARY KEY,
  knowledge_doc_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  section_heading TEXT NOT NULL DEFAULT '',
  raw_text TEXT NOT NULL DEFAULT '',
  normalized_text TEXT NOT NULL DEFAULT '',
  keywords_text TEXT NOT NULL DEFAULT '',
  char_count INTEGER NOT NULL DEFAULT 0,
  extraction_status TEXT NOT NULL DEFAULT 'extracted' CHECK (extraction_status IN ('extracted', 'empty', 'failed')),
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (knowledge_doc_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_kpages_doc_page ON knowledge_pages(knowledge_doc_id, page_number);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  knowledge_doc_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  section_heading TEXT NOT NULL DEFAULT '',
  chunk_text TEXT NOT NULL DEFAULT '',
  normalized_text TEXT NOT NULL DEFAULT '',
  char_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (knowledge_doc_id, page_number, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_kchunks_doc_page ON knowledge_chunks(knowledge_doc_id, page_number);
