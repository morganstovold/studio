ALTER TABLE `companies` ADD `slug` text;--> statement-breakpoint
CREATE UNIQUE INDEX `companies_slug` ON `companies` (`slug`);