CREATE TABLE `site_deploys` (
	`id` text PRIMARY KEY NOT NULL,
	`siteId` text NOT NULL,
	`stage` text NOT NULL,
	`status` text NOT NULL,
	`by` text DEFAULT 'push' NOT NULL,
	`url` text,
	`commit` text,
	`pages` integer,
	`scores` text,
	`run` text,
	`startedAt` integer NOT NULL,
	`endedAt` integer,
	FOREIGN KEY (`siteId`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `site_deploys_site` ON `site_deploys` (`siteId`,`startedAt`);