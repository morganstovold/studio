ALTER TABLE `companies` ADD `contactName` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `outreach` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `touches` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `companies` ADD `lastTouchAt` integer;--> statement-breakpoint
ALTER TABLE `companies` ADD `nextTouchAt` integer;--> statement-breakpoint
ALTER TABLE `companies` ADD `draftSubject` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `draftBody` text;--> statement-breakpoint
UPDATE `companies` SET
  `outreach` = (SELECT CASE WHEN p.`status` IN ('queued','contacted','replied','not_now') THEN p.`status` END FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1),
  `touches` = COALESCE((SELECT p.`touches` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1), 0),
  `lastTouchAt` = (SELECT p.`lastTouchAt` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1),
  `nextTouchAt` = (SELECT p.`nextTouchAt` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1),
  `contactName` = (SELECT p.`contactName` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1),
  `draftSubject` = (SELECT p.`draftSubject` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1),
  `draftBody` = (SELECT p.`draftBody` FROM `prospects` p WHERE p.`companyId` = `companies`.`id` LIMIT 1)
WHERE `id` IN (SELECT `companyId` FROM `prospects` WHERE `companyId` IS NOT NULL);--> statement-breakpoint
UPDATE `prospects` SET `status` = 'not_now', `nextTouchAt` = NULL WHERE `companyId` IS NULL AND `status` IN ('queued','contacted');--> statement-breakpoint
UPDATE `prospects` SET `status` = 'company' WHERE `companyId` IS NOT NULL;
