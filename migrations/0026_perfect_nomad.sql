CREATE TABLE `mail_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`threadId` text NOT NULL,
	`body` text NOT NULL,
	`by` text NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`threadId`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mail_drafts_thread` ON `mail_drafts` (`threadId`,`createdAt`);