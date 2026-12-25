ALTER TABLE `ad_accounts` ADD `timeZone` text DEFAULT 'America/Los_Angeles' NOT NULL;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `offeredAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `agreedAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `agreedName` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `agreedEmail` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `agreedText` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `brief` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `briefAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `subscriptionId` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `subscriptionStatus` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `fundedAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `cardLast4` text;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `cardLimit` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `capsAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `launchedAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `checkedAt` integer;--> statement-breakpoint
ALTER TABLE `ad_accounts` ADD `alert` text;