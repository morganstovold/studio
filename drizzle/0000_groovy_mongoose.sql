CREATE TABLE `agreements` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`title` text NOT NULL,
	`plan` text NOT NULL,
	`version` text NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`signerName` text,
	`signerEmail` text,
	`signedAt` integer,
	`bodyHash` text,
	`fileKey` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `change_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`title` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`size` text DEFAULT 'small' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`threadId` text,
	`createdAt` integer NOT NULL,
	`doneAt` integer,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'charity' NOT NULL,
	`status` text DEFAULT 'lead' NOT NULL,
	`website` text,
	`phone` text,
	`email` text,
	`address` text,
	`city` text,
	`state` text,
	`ein` text,
	`category` text,
	`revenue` integer,
	`description` text,
	`introducedBy` text,
	`portalToken` text,
	`stripeCustomerId` text,
	`plan` text,
	`subscriptionId` text,
	`subscriptionStatus` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_portal` ON `companies` (`portalToken`);--> statement-breakpoint
CREATE INDEX `companies_ein` ON `companies` (`ein`);--> statement-breakpoint
CREATE TABLE `concepts` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`token` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content` text NOT NULL,
	`costCents` real DEFAULT 0 NOT NULL,
	`expiresAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `concepts_token_unique` ON `concepts` (`token`);--> statement-breakpoint
CREATE INDEX `concepts_company` ON `concepts` (`companyId`);--> statement-breakpoint
CREATE TABLE `deals` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`companyId` text,
	`stage` text DEFAULT 'lead' NOT NULL,
	`monthly` integer DEFAULT 0 NOT NULL,
	`setup` integer DEFAULT 0 NOT NULL,
	`nextStep` text,
	`nextStepAt` integer,
	`position` real DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `deals_company` ON `deals` (`companyId`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`detail` text,
	`actor` text DEFAULT 'You' NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `events_company` ON `events` (`companyId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text,
	`number` text,
	`status` text NOT NULL,
	`cents` integer NOT NULL,
	`url` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`threadId` text NOT NULL,
	`direction` text NOT NULL,
	`fromName` text DEFAULT '' NOT NULL,
	`fromEmail` text NOT NULL,
	`toEmails` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`messageIdHeader` text,
	`attachments` text NOT NULL,
	`sentAt` integer NOT NULL,
	FOREIGN KEY (`threadId`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `messages_thread` ON `messages` (`threadId`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notes_company` ON `notes` (`companyId`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`email` text,
	`phone` text,
	`title` text,
	`companyId` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `people_company` ON `people` (`companyId`);--> statement-breakpoint
CREATE INDEX `people_email` ON `people` (`email`);--> statement-breakpoint
CREATE TABLE `prospects` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`ein` text,
	`name` text NOT NULL,
	`kind` text DEFAULT 'charity' NOT NULL,
	`address` text,
	`city` text,
	`state` text,
	`ntee` text,
	`revenue` integer,
	`assets` integer,
	`filedThrough` integer,
	`website` text,
	`websiteStatus` text DEFAULT 'unknown' NOT NULL,
	`email` text,
	`phone` text,
	`contactName` text,
	`introducedBy` text,
	`audit` text,
	`score` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`companyId` text,
	`draftSubject` text,
	`draftBody` text,
	`touches` integer DEFAULT 0 NOT NULL,
	`lastTouchAt` integer,
	`nextTouchAt` integer,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prospects_ein_unique` ON `prospects` (`ein`);--> statement-breakpoint
CREATE INDEX `prospects_score` ON `prospects` (`status`,`score`);--> statement-breakpoint
CREATE INDEX `prospects_city` ON `prospects` (`city`);--> statement-breakpoint
CREATE INDEX `prospects_revenue` ON `prospects` (`revenue`);--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`title` text NOT NULL,
	`scope` text DEFAULT '' NOT NULL,
	`items` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`acceptedBy` text,
	`acceptedAt` integer,
	`stripeInvoiceId` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`workspaceId`, `key`)
);
--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`companyId` text,
	`status` text DEFAULT 'planning' NOT NULL,
	`slug` text,
	`domain` text,
	`repo` text,
	`byHand` integer DEFAULT false NOT NULL,
	`brief` text,
	`notifyEmail` text,
	`submissionKey` text NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sites_slug_unique` ON `sites` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `sites_submissionKey_unique` ON `sites` (`submissionKey`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`siteId` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`siteId`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `submissions_site` ON `submissions` (`siteId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `suppressions` (
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`email` text NOT NULL,
	`reason` text NOT NULL,
	`createdAt` integer NOT NULL,
	PRIMARY KEY(`workspaceId`, `email`)
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`title` text NOT NULL,
	`companyId` text,
	`dueAt` integer,
	`doneAt` integer,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tasks_open` ON `tasks` (`doneAt`,`dueAt`);--> statement-breakpoint
CREATE TABLE `threads` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text,
	`subject` text DEFAULT '' NOT NULL,
	`snippet` text DEFAULT '' NOT NULL,
	`lastAt` integer NOT NULL,
	`lastDirection` text NOT NULL,
	`unread` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `threads_company` ON `threads` (`companyId`);--> statement-breakpoint
CREATE INDEX `threads_last` ON `threads` (`lastAt`);