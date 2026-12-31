CREATE TABLE `live_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`edition_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_id` text,
	`automatic` integer DEFAULT 0 NOT NULL,
	`detail` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `live_log_edition` ON `live_log` (`edition_id`,`id`);--> statement-breakpoint
CREATE TABLE `live_state` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `vote_windows` (
	`edition_id` text NOT NULL,
	`performance_id` text NOT NULL,
	`opened_at` integer NOT NULL,
	`closes_at` integer,
	`closed_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vote_windows_pk` ON `vote_windows` (`edition_id`,`performance_id`);--> statement-breakpoint
ALTER TABLE `votes` ADD `updated_at` integer;