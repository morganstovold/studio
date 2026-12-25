CREATE TABLE `ad_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`provider` text DEFAULT 'google' NOT NULL,
	`externalId` text,
	`status` text DEFAULT 'setup' NOT NULL,
	`pausedWhy` text,
	`budget` integer NOT NULL,
	`feePercent` real NOT NULL,
	`feeMin` integer NOT NULL,
	`readThrough` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ad_accounts_company` ON `ad_accounts` (`companyId`,`provider`);--> statement-breakpoint
CREATE TABLE `ad_days` (
	`accountId` text NOT NULL,
	`date` text NOT NULL,
	`impressions` integer DEFAULT 0 NOT NULL,
	`clicks` integer DEFAULT 0 NOT NULL,
	`conversions` real DEFAULT 0 NOT NULL,
	`spend` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`accountId`, `date`),
	FOREIGN KEY (`accountId`) REFERENCES `ad_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `ad_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`accountId` text NOT NULL,
	`kind` text NOT NULL,
	`cents` integer NOT NULL,
	`date` text NOT NULL,
	`note` text,
	`invoiceId` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`accountId`) REFERENCES `ad_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ad_ledger_account` ON `ad_ledger` (`accountId`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `ad_ledger_invoice` ON `ad_ledger` (`invoiceId`);