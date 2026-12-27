CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`date` text NOT NULL,
	`cents` integer NOT NULL,
	`kind` text NOT NULL,
	`payee` text NOT NULL,
	`method` text NOT NULL,
	`reference` text,
	`note` text,
	`photographerId` text,
	`shootId` text,
	`companyId` text,
	`receiptName` text,
	`receiptType` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`photographerId`) REFERENCES `photographers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`shootId`) REFERENCES `shoots`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `expenses_date` ON `expenses` (`date`);--> statement-breakpoint
CREATE INDEX `expenses_photographer` ON `expenses` (`photographerId`,`date`);--> statement-breakpoint
CREATE TABLE `photographers` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`email` text,
	`phone` text,
	`area` text,
	`portfolio` text,
	`standing` text DEFAULT 'trying' NOT NULL,
	`payBy` text,
	`payTo` text,
	`rates` text,
	`agreedOn` text,
	`w9On` text,
	`notes` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shoot_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`shootId` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`bytes` integer NOT NULL,
	`crc` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`sizes` text NOT NULL,
	`pick` text,
	`shows` text,
	`siteFile` text,
	`position` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`shootId`) REFERENCES `shoots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `shoot_photos_shoot` ON `shoot_photos` (`shootId`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `shoot_photos_same` ON `shoot_photos` (`shootId`,`name`,`bytes`,`crc`);--> statement-breakpoint
CREATE TABLE `shoots` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text,
	`photographerId` text,
	`title` text NOT NULL,
	`kind` text DEFAULT 'site' NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`day` text,
	`time` text,
	`place` text,
	`brief` text,
	`feeCents` integer DEFAULT 0 NOT NULL,
	`priceCents` integer DEFAULT 0 NOT NULL,
	`quoteId` text,
	`releasedOn` text,
	`deliveredAt` integer,
	`sharedAt` integer,
	`coverId` text,
	`notes` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`photographerId`) REFERENCES `photographers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`quoteId`) REFERENCES `quotes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `shoots_company` ON `shoots` (`companyId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `shoots_photographer` ON `shoots` (`photographerId`);