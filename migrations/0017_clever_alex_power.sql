DROP INDEX `prospects_waiting`;--> statement-breakpoint
CREATE INDEX `prospects_company` ON `prospects` (`companyId`);--> statement-breakpoint
CREATE INDEX `prospects_waiting` ON `prospects` (`status`,`fit`,`checkedAt`,`score`);