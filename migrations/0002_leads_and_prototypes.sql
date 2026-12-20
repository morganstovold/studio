DROP TABLE `concepts`;--> statement-breakpoint
DROP INDEX `prospects_osmId_unique`;--> statement-breakpoint
ALTER TABLE `prospects` DROP COLUMN `lat`;--> statement-breakpoint
ALTER TABLE `prospects` DROP COLUMN `lng`;--> statement-breakpoint
ALTER TABLE `prospects` DROP COLUMN `placed`;--> statement-breakpoint
ALTER TABLE `prospects` DROP COLUMN `osmId`;--> statement-breakpoint
CREATE TABLE `prototype_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`prototypeId` text NOT NULL,
	`number` integer NOT NULL,
	`html` text NOT NULL,
	`request` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`missing` text NOT NULL,
	`costCents` real DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`prototypeId`) REFERENCES `prototypes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prototype_versions_number` ON `prototype_versions` (`prototypeId`,`number`);--> statement-breakpoint
CREATE TABLE `prototypes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`token` text NOT NULL,
	`sharedVersion` integer,
	`study` text,
	`pictures` text,
	`buildingAt` integer,
	`problem` text,
	`expiresAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prototypes_token_unique` ON `prototypes` (`token`);--> statement-breakpoint
CREATE INDEX `prototypes_company` ON `prototypes` (`companyId`);--> statement-breakpoint
DROP INDEX `prospects_score`;--> statement-breakpoint
ALTER TABLE `prospects` ADD `placeId` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `host` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `confidence` real;--> statement-breakpoint
ALTER TABLE `prospects` ADD `places` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `prospects` ADD `solo` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `prospects` ADD `checkedAt` integer;--> statement-breakpoint
ALTER TABLE `prospects` ADD `checkNote` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `fit` text DEFAULT 'unsure' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `prospects_placeId_unique` ON `prospects` (`placeId`);--> statement-breakpoint
CREATE UNIQUE INDEX `prospects_host_unique` ON `prospects` (`host`);--> statement-breakpoint
CREATE INDEX `prospects_score` ON `prospects` (`status`,`fit`,`score`);