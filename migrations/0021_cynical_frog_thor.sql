CREATE TABLE `site_events` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`site` text NOT NULL,
	`slug` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`doc` text NOT NULL,
	`cover` text,
	`publishedAt` integer,
	`liveAt` integer,
	`updatedBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`startsOn` text,
	`endsOn` text,
	`time` text,
	`place` text,
	`address` text,
	`link` text,
	`linkLabel` text,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_events_slug` ON `site_events` (`site`,`slug`);--> statement-breakpoint
CREATE INDEX `site_events_company` ON `site_events` (`companyId`,`startsOn`);--> statement-breakpoint
CREATE TABLE `sponsors` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`site` text NOT NULL,
	`slug` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`doc` text NOT NULL,
	`cover` text,
	`publishedAt` integer,
	`liveAt` integer,
	`updatedBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`link` text,
	`tier` text,
	`note` text,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sponsors_slug` ON `sponsors` (`site`,`slug`);--> statement-breakpoint
CREATE INDEX `sponsors_company` ON `sponsors` (`companyId`,`position`);