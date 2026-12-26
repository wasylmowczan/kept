CREATE TABLE `headings` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`project_id` text NOT NULL,
	`sort_order` real DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`created_at` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `headings_user_updated` ON `headings` (`user_id`,`updated_at`);--> statement-breakpoint
ALTER TABLE `todos` ADD `heading_id` text;