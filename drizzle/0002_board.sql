ALTER TABLE `projects` ADD `view_mode` text DEFAULT 'list' NOT NULL;--> statement-breakpoint
ALTER TABLE `todos` ADD `in_progress` integer DEFAULT false NOT NULL;