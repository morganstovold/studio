CREATE TABLE `intakes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`business` text NOT NULL,
	`kind` text DEFAULT 'business' NOT NULL,
	`contact` text NOT NULL,
	`email` text NOT NULL,
	`phone` text,
	`city` text,
	`website` text,
	`wants` text NOT NULL,
	`dislikes` text,
	`photos` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`companyId` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `intakes_status` ON `intakes` (`status`,`createdAt`);--> statement-breakpoint
CREATE INDEX `intakes_company` ON `intakes` (`companyId`);