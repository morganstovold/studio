CREATE TABLE `activity` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`personId` text,
	`who` text NOT NULL,
	`kind` text NOT NULL,
	`what` text NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`personId`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `activity_company` ON `activity` (`companyId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `albums` (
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
	`town` text,
	`year` text,
	`kind` text,
	`position` integer DEFAULT 0 NOT NULL,
	`photos` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `albums_slug` ON `albums` (`site`,`slug`);--> statement-breakpoint
CREATE INDEX `albums_company` ON `albums` (`companyId`,`position`);--> statement-breakpoint
CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`companyId` text NOT NULL,
	`site` text NOT NULL,
	`name` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`widths` text NOT NULL,
	`bytes` integer NOT NULL,
	`who` text NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_company` ON `media` (`companyId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `portal_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`personId` text NOT NULL,
	`codeHash` text NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`personId`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `portal_codes_person` ON `portal_codes` (`personId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `portal_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`personId` text NOT NULL,
	`companyId` text NOT NULL,
	`agent` text,
	`createdAt` integer NOT NULL,
	`lastAt` integer NOT NULL,
	`expiresAt` integer NOT NULL,
	FOREIGN KEY (`personId`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `portal_sessions_person` ON `portal_sessions` (`personId`);--> statement-breakpoint
CREATE TABLE `posts` (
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
	`author` text,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posts_slug` ON `posts` (`site`,`slug`);--> statement-breakpoint
CREATE INDEX `posts_company` ON `posts` (`companyId`,`updatedAt`);--> statement-breakpoint
CREATE TABLE `versions` (
	`id` text PRIMARY KEY NOT NULL,
	`of` text NOT NULL,
	`entryId` text NOT NULL,
	`snapshot` text NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`who` text NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `versions_entry` ON `versions` (`entryId`,`createdAt`);--> statement-breakpoint
ALTER TABLE `people` ADD `portalRole` text;--> statement-breakpoint
ALTER TABLE `sites` ADD `content` text;