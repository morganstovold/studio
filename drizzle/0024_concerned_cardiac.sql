ALTER TABLE `companies` ADD `introEndsAt` integer;--> statement-breakpoint
ALTER TABLE `invoices` ADD `fullCents` integer;--> statement-breakpoint
ALTER TABLE `terms` ADD `intro` integer DEFAULT false NOT NULL;