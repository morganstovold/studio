ALTER TABLE `prospects` ADD `lat` real;--> statement-breakpoint
ALTER TABLE `prospects` ADD `lng` real;--> statement-breakpoint
ALTER TABLE `prospects` ADD `placed` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `category` text;--> statement-breakpoint
ALTER TABLE `prospects` ADD `osmId` text;--> statement-breakpoint
CREATE UNIQUE INDEX `prospects_osmId_unique` ON `prospects` (`osmId`);