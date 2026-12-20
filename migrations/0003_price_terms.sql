CREATE TABLE `terms` (
	`id` text PRIMARY KEY NOT NULL,
	`workspaceId` text DEFAULT 'main' NOT NULL,
	`companyId` text NOT NULL,
	`agreementId` text,
	`plan` text NOT NULL,
	`price` integer NOT NULL,
	`yearly` integer DEFAULT false NOT NULL,
	`setup` integer NOT NULL,
	`freeMonths` integer DEFAULT 0 NOT NULL,
	`note` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agreementId`) REFERENCES `agreements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `terms_agreementId_unique` ON `terms` (`agreementId`);