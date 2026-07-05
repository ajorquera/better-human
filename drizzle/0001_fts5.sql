-- FTS5 full-text index over Source Documents (title + content), using SQLite's
-- external-content pattern so the index shadows `source_documents` without
-- duplicating storage. Kept in sync entirely by triggers below — application
-- code never writes to the index directly.
CREATE VIRTUAL TABLE `source_documents_fts` USING fts5(
	title,
	content,
	content='source_documents',
	content_rowid='id'
);
--> statement-breakpoint
-- Insert: mirror the new row into the index.
CREATE TRIGGER `source_documents_ai` AFTER INSERT ON `source_documents` BEGIN
	INSERT INTO `source_documents_fts`(`rowid`, `title`, `content`)
	VALUES (new.`id`, new.`title`, new.`content`);
END;
--> statement-breakpoint
-- Delete: emit the fts5 'delete' command so the index drops the old row.
-- Source Documents are immutable, but the trigger keeps the index correct if a
-- row is ever removed (e.g. a test teardown).
CREATE TRIGGER `source_documents_ad` AFTER DELETE ON `source_documents` BEGIN
	INSERT INTO `source_documents_fts`(`source_documents_fts`, `rowid`, `title`, `content`)
	VALUES ('delete', old.`id`, old.`title`, old.`content`);
END;
--> statement-breakpoint
-- Update: retract the old row from the index, then insert the new values.
CREATE TRIGGER `source_documents_au` AFTER UPDATE ON `source_documents` BEGIN
	INSERT INTO `source_documents_fts`(`source_documents_fts`, `rowid`, `title`, `content`)
	VALUES ('delete', old.`id`, old.`title`, old.`content`);
	INSERT INTO `source_documents_fts`(`rowid`, `title`, `content`)
	VALUES (new.`id`, new.`title`, new.`content`);
END;
