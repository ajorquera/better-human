CREATE TABLE `engagement_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_path` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `engagement_rules_source_path_unique` ON `engagement_rules` (`source_path`);--> statement-breakpoint
ALTER TABLE `profile_claims` ADD `source_path` text;