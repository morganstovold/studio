CREATE TABLE `site_incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`siteId` text NOT NULL,
	`cause` text NOT NULL,
	`severity` text NOT NULL,
	`detail` text NOT NULL,
	`cloudflare` text,
	`startedAt` integer NOT NULL,
	`endedAt` integer,
	FOREIGN KEY (`siteId`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `site_incidents_site` ON `site_incidents` (`siteId`,`startedAt`);