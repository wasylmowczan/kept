CREATE TABLE `integrations` (
	`user_id` text PRIMARY KEY NOT NULL,
	`github_token` text,
	`github_login` text,
	`cloudflare_token` text,
	`cloudflare_account_id` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `repo` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `worker` text;