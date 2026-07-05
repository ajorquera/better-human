CREATE TABLE `source_documents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`authored_at` text NOT NULL,
	`source_path` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
